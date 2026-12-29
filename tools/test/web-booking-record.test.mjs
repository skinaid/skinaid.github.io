// node --test 'tools/test/*.test.mjs' — сайтын онлайн (UB Beauty) захиалгын НЭР-УТАСГҮЙ хуулбар (admin «Захиалга»-д мөр болно):
// assets/js/booking-record.js (цэвэр хэлбэр) ↔ firestore.rules (хоёр дахь `allow create`) ↔ дуудах газрууд (booking.js,
// backend.js, main.js — эх кодоор). Emulator-гүй (Java байхгүй): дүрмийн бодит шалгалт = console-ийн Rules Playground ба
// нийтэлсний дараа сайтаас. Энд байгаа бүх дугаар, нэр, утас ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
// admin-lib.test.mjs-ийн адил data: URL-ээр (хөтчийн ES module-ийг Node-д шууд)
const REC_SRC = read('assets/js/booking-record.js');
const { ubRecord, UB_RECORD_KEYS, UB_RECORD_PREFIX } = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(REC_SRC));

const ID = '0a1b2c3d-1111-4222-8333-444455556666';
const OK = { id: ID, service: 'Арьсны үзлэг', date: '2026-12-05', time: '10:30', doctor: 'Туршилт Эмч' };

const RULES = read('firestore.rules').replace(/\/\/.*$/gm, '');
/** `match /bookings/{id} { … }` блокийн бие (хаалт тэнцүүлж) */
const BOOKINGS = (() => {
  const at = RULES.indexOf('match /bookings/{');
  assert.ok(at >= 0, 'bookings match олдсонгүй');
  let i = RULES.indexOf('{', RULES.indexOf('}', at) + 1);
  const start = i;
  for (let depth = 0; i < RULES.length; i++) {
    if (RULES[i] === '{') depth++;
    else if (RULES[i] === '}' && --depth === 0) break;
  }
  return RULES.slice(start, i + 1);
})();
const creates = [...BOOKINGS.matchAll(/allow create: if([\s\S]*?);/g)].map((m) => m[1]);
const list = (s) => [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]);
const keysOf = (rule, fn) => list(new RegExp(`keys\\(\\)\\.${fn}\\(\\[([^\\]]*)\\]\\)`).exec(rule)[1]);

test('ubRecord: зөв захиалга → `ub_<дугаар>` баримт, яг зөвшөөрсөн талбарууд', () => {
  const r = ubRecord(OK);
  assert.equal(r.id, UB_RECORD_PREFIX + ID);
  assert.deepEqual(r.data, { source: 'ub', status: 'new', ubId: ID, service: 'Арьсны үзлэг', date: '2026-12-05', time: '10:30', doctor: 'Туршилт Эмч' });
  // createdAt-ийг backend.js serverTimestamp()-аар нэмнэ → нийлээд UB_RECORD_KEYS
  assert.deepEqual([...Object.keys(r.data), 'createdAt'].sort(), [...UB_RECORD_KEYS].sort());
  // Дугаар том үсгээр ирсэн ч нэг л баримт (id тогтмол → давхардахгүй)
  assert.equal(ubRecord({ ...OK, id: `  ${ID.toUpperCase()} ` }).id, r.id);
  // Мэргэжилтэнгүй (эмчгүй эмнэлгийн тохиргоо) байж болно
  assert.equal(ubRecord({ ...OK, doctor: undefined }).data.doctor, '');
  assert.equal(ubRecord({ ...OK, doctor: null }).data.doctor, '');
});

test('ubRecord: нэр, утас, тэмдэглэл дамжсан ч баримтад ОРОХГҮЙ', () => {
  const r = ubRecord({
    ...OK, name: 'Зохиомол Нэр', phone: '88000000', note: 'зохиомол тэмдэглэл', message: 'зохиомол мессеж',
    customer: { name: 'Зохиомол Нэр', phone: '88000000' }, payment: { amount: 30000, qr_text: 'QR' }, short_url: 'https://example.test/x',
  });
  const flat = JSON.stringify(r);
  for (const leak of ['Зохиомол', '88000000', 'тэмдэглэл', 'мессеж', 'customer', 'payment', 'QR', 'example.test', '30000']) {
    assert.ok(!flat.includes(leak), `хуулбарт орсон: ${leak}`);
  }
  assert.deepEqual(Object.keys(r).sort(), ['data', 'id']);
  assert.deepEqual(Object.keys(r.data).sort(), ['date', 'doctor', 'service', 'source', 'status', 'time', 'ubId']);
  // Эх кодод ч эдгээр талбарыг уншдаггүй
  assert.ok(!/\bo\.(?:name|phone|note|message|customer|payment)\b/.test(REC_SRC));
});

test('ubRecord: мөр таслах, урт хязгаар — үйлчилгээ ≤ 120, мэргэжилтэн ≤ 80, нэг мөр', () => {
  const r = ubRecord({ ...OK, service: `  Арьсны\n үзлэг \t ${'я'.repeat(200)}`, doctor: `Туршилт\nЭмч ${'ө'.repeat(200)}` });
  assert.equal(r.data.service.length, 120);
  assert.equal(r.data.doctor.length, 80);
  assert.ok(r.data.service.startsWith('Арьсны үзлэг я'));
  assert.ok(!/[\n\t]/.test(r.data.service + r.data.doctor));
});

test('ubRecord: дугаар, үйлчилгээ, огноо, цаг буруу бол null (бичихгүй)', () => {
  const bad = [
    null, undefined, 'мөр', 42, [], {},
    { ...OK, id: '' }, { ...OK, id: 'ub_' + ID }, { ...OK, id: ID.slice(1) }, { ...OK, id: ID + '/x' }, { ...OK, id: 12345 },
    { ...OK, id: ID.replace('0a1b', 'zzzz') },
    { ...OK, service: '' }, { ...OK, service: '   ' }, { ...OK, service: { name: 'Арьсны үзлэг' } },
    { ...OK, date: '' }, { ...OK, date: '2026-12-5' }, { ...OK, date: '2026.12.05' }, { ...OK, date: 20261205 },
    { ...OK, time: '' }, { ...OK, time: '9:00' }, { ...OK, time: '10:30:00' }, { ...OK, time: 1030 },
  ];
  for (const d of bad) assert.equal(ubRecord(d), null, JSON.stringify(d));
});

test('rules: bookings-д хоёр `allow create` — хуучин (нөөц маягт) хэвээр, шинэ (онлайн хуулбар) нэр-утасгүй', () => {
  assert.equal(creates.length, 2);
  const [web, ub] = creates;
  // Хуучин дүрэм хөндөгдөөгүй (console-д нийтэлсэн хувилбартай ижил)
  const WEB_KEYS = ['name', 'phone', 'service', 'date', 'message', 'status', 'source', 'createdAt'];
  assert.deepEqual(keysOf(web, 'hasOnly'), [...WEB_KEYS, 'origin']);
  assert.deepEqual(keysOf(web, 'hasAll'), WEB_KEYS);
  assert.match(web, /incoming\(\)\.source == 'web'/);
  assert.match(web, /isStr\(incoming\(\)\.name, 2, 80\)/);
  assert.match(web, /incoming\(\)\.phone\.replace\('\[\^0-9\]', ''\)\.size\(\) >= 8/);
  // Шинэ дүрэм: талбарууд = booking-record.js-ийн UB_RECORD_KEYS, яг тэр дарааллаар
  assert.deepEqual(keysOf(ub, 'hasOnly'), [...UB_RECORD_KEYS, 'origin']);
  assert.deepEqual(keysOf(ub, 'hasAll'), [...UB_RECORD_KEYS]);
  assert.ok(!/\b(?:name|phone|message|note)\b/.test(ub), 'онлайн хуулбарын дүрэмд нэр / утас / мессеж');
  assert.match(ub, /incoming\(\)\.source == 'ub'/);
  assert.match(ub, /incoming\(\)\.status == 'new'/);
  assert.match(ub, /id == 'ub_' \+ incoming\(\)\.ubId/, 'баримтын id = ub_ + дугаар (давхардахгүй)');
  assert.match(ub, /incoming\(\)\.createdAt == request\.time/);
  // Хоёр салбар бие биеэ орлохгүй: `source` талбар заавал байх ба өөр утгатай
  assert.ok(!/'ub'/.test(web) && !/'web'/.test(ub));
  // Унших / устгах / засах — зөвхөн admin (хэвээр); нийтэд update, read байхгүй
  assert.match(BOOKINGS, /allow read, delete: if isAdmin\(\);/);
  assert.match(BOOKINGS, /allow update: if isAdmin\(\)\s*&& incoming\(\)\.diff\(resource\.data\)\.affectedKeys\(\)\.hasOnly\(\['status', 'note', 'updatedAt', 'updatedBy'\]\)/);
  assert.deepEqual([...BOOKINGS.matchAll(/allow ([a-z, ]+):/g)].map((m) => m[1]), ['create', 'create', 'read, delete', 'update']);
});

test('rules ↔ booking-record.js: regex, уртын хязгаар таарна — ubRecord-ийн гаргасан бүхэн дүрмийг давна', () => {
  const ub = creates[1];
  // Дүрмийн regex ('^[0-9]…$') ↔ JS-ийн regex (\d ↔ [0-9])
  const ruleRe = (field) => new RegExp(new RegExp(`incoming\\(\\)\\.${field}\\.matches\\('([^']+)'\\)`).exec(ub)[1]);
  const jsRe = (name) => new RegExp(`const ${name} = /(.+)/;`).exec(REC_SRC)[1].replace(/\\d/g, '[0-9]');
  assert.equal(ruleRe('ubId').source, jsRe('UUID_RE'));
  assert.equal(ruleRe('date').source, jsRe('YMD_RE'));
  assert.equal(ruleRe('time').source, jsRe('HM_RE'));
  const span = (field) => new RegExp(`isStr\\(incoming\\(\\)(?:\\.${field}|\\['${field}'\\]), (\\d+), (\\d+)\\)`).exec(ub).slice(1).map(Number);
  assert.deepEqual(span('ubId'), [36, 36]);
  assert.deepEqual(span('service'), [1, 120]);
  assert.deepEqual(span('date'), [10, 10]);
  assert.deepEqual(span('time'), [5, 5]);
  assert.deepEqual(span('doctor'), [0, 80]);
  // Хязгаарын тохиолдлууд: хамгийн урт / хоосон утгууд
  const samples = [
    OK, { ...OK, doctor: '' }, { ...OK, service: 'я'.repeat(500), doctor: 'ө'.repeat(500) }, { ...OK, service: 'А', id: ID.toUpperCase() },
  ];
  for (const s of samples) {
    const { id, data } = ubRecord(s);
    assert.equal(id, 'ub_' + data.ubId);
    for (const f of ['ubId', 'service', 'date', 'time', 'doctor']) {
      const [min, max] = span(f);
      assert.ok(data[f].length >= min && data[f].length <= max, `${f}: ${data[f].length}`);
    }
    for (const f of ['ubId', 'date', 'time']) assert.ok(ruleRe(f).test(data[f]), f);
  }
});

test('booking.js: хуулбарыг захиалга АМЖИЛТТАЙ болсны дараа л, хариу хүлээлгүй бичнэ; нэр, утас, тэмдэглэл дамжуулахгүй', () => {
  const src = read('assets/js/booking.js');
  const calls = [...src.matchAll(/\brecordCopy\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(calls, ['b', 'data.booking'], 'тодорхойлолт + ганц дуудлага');
  // Дараалал: POST → хариу шалгах → хуулбар → төлбөрийн / амжилтын дэлгэц
  const at = (s) => { const i = src.indexOf(s); assert.ok(i >= 0, s); return i; };
  const call = at('recordCopy(data.booking);');
  assert.ok(at('const data = await postBooking(payload, S.pending.key);') < call);
  assert.ok(at("if (!data.booking || typeof data.booking !== 'object') throw new ApiError('INTERNAL', 200);") < call);
  assert.ok(call < at('await proceed(data.booking, name, phone,'));
  assert.match(src, /async function proceed\(b, name, phone, visit\) \{[\s\S]*?showPayment\(b, name, phone\);\s*else showDone\(b, name, phone\);\s*\}/);
  // Honeypot (бот) зам POST-оос ч, хуулбараас ч ӨМНӨ буцна
  const hp = at('if (el.hp.value) {');
  assert.ok(hp < at('const data = await postBooking('));
  assert.ok(!src.slice(hp, src.indexOf('\n', hp)).includes('recordCopy'));
  // Дуудлага `await`-гүй (үйлчлүүлэгч хүлээхгүй)
  assert.ok(!/await\s+recordCopy/.test(src));

  const body = src.slice(at('function recordCopy(b) {'), at("form.addEventListener('submit'"));
  // Хуулбарын объект: яг эдгээр 5 талбар — ubRecord-ийн уншдаг талбарууд
  const copy = /const copy = \{([\s\S]*?)\n {6}\};/.exec(body)[1];
  assert.deepEqual([...copy.matchAll(/^\s{8}(\w+):/gm)].map((m) => m[1]), ['id', 'service', 'date', 'time', 'doctor']);
  // Маягтын нэр, утас, тэмдэглэл (el.name / phone / note / customer / payload) энд огт хүрэхгүй
  assert.ok(!/\bel\.|\bphone\b|\bnote\b|\bcustomer\b|\bpayload\b|lastName|givenName/.test(body), 'recordCopy маягтын хувийн талбарт хүрч байна');
  // Алдааг залгина (sync + async), хариуг хүлээхгүй
  assert.match(body, /try \{[\s\S]*\} catch \(_\) \{/);
  assert.match(body, /\.catch\(\(\) => \{/);
  assert.ok(!/\bawait\b/.test(body));
  // Ижил захиалгыг (Idempotency давталт) хоёр удаа бичихгүй
  assert.match(body, /copied\.has\(b\.id\)\) return;/);
  assert.match(body, /backend\.recordUbBooking\(copy\)/);
});

test('backend.js / main.js: хуулбар тогтмол id-тай setDoc-оор; ачаалагч нэг (SkinAidLoadBackend)', () => {
  const be = read('assets/js/backend.js');
  assert.match(be, /import \{ ubRecord \} from '\.\/booking-record\.js(?:\?v=[0-9a-f]+)?';/);
  const fn = /export async function recordUbBooking\(d\) \{([\s\S]*?)\n\}/.exec(be)[1];
  assert.match(fn, /const rec = ubRecord\(d\);/);
  assert.match(fn, /if \(!rec\) throw new Error\('invalid-ub-record'\);/);
  assert.match(fn, /await setDoc\(doc\(db, 'bookings', rec\.id\), \{ \.\.\.rec\.data, createdAt: serverTimestamp\(\) \}\);/);
  assert.ok(!/addDoc|merge/.test(fn), 'санамсаргүй id / merge (update) биш');
  assert.ok(!/\bd\.(?!$)/.test(fn.replace(/ubRecord\(d\)/, '')), 'd-ийн талбарыг шууд уншихгүй — зөвхөн ubRecord-оор');
  assert.match(be, /const api = \{ submitBooking, recordUbBooking, settings: null, ready: null \};/);
  // Нөөц маягтын бичилт хэвээр
  assert.match(be, /const ref = await addDoc\(collection\(db, 'bookings'\), payload\);/);
  assert.match(read('assets/js/main.js'), /window\.SkinAidLoadBackend = loadBackend;/);
});

test('нууцлалын бодлого: онлайн захиалгын товч бүртгэл Firebase-д хадгалагддагийг дурдсан', () => {
  const p = read('privacy/index.html');
  assert.match(p, /Онлайн захиалга үүсэхэд түүний товч бүртгэл \([^)]*нэр, утасгүй\) Google Firebase/);
});
