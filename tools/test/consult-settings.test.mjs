// «Онлайн үзлэг» — модулийн тохиргоо (api/_lib/consult/settings.js) ба түлхүүрүүд (tokens.js): анхны утга = УНТРААЛТТАЙ, нээхэд дутуу зүйлс,
// эмч нэвтэрч байж баталгаажих хаяг, мэдэгдлийн бичвэрийн хувилбар; захиалгын түлхүүрийг өөр захиалга, өөр зориулалтад хэрэглэх боломжгүй. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blockers, cleanSettings, DEFAULT_MIN_NOTICE_H, doctorEmail, FAULT_MS, MAX_DOCTORS, MAX_MIN_NOTICE_H, MODES, NOTICE_GRACE_MS, NOTICE_LIMITS, NOTICE_LOG, noticeRev, noticesByRev, openingGaps, readSettings, savedDoctor,
  SWEEP_DEAD_MS, SWEEP_LATE_MS, sweepHealth,
} from '../../api/_lib/consult/settings.js';
import { NOTICE_REFUND, NOTICE_RESCHEDULE } from '../../api/_lib/consult/texts.js';
import { customerToken, readCustomerToken, testKey, testKeyOk } from '../../api/_lib/consult/tokens.js';

const DOC1 = '8bf02f98-96a1-4f7b-8c64-fac6d0ff6af8';
const DOC2 = '8545893f-510b-4d53-8dda-f09a2a0cb45d';
const META = { nowMs: Date.parse('2027-01-05T02:00:00Z'), by: 'hello@skinaid.mn' };
const good = (over = {}) => ({ mode: 'test', minNoticeH: 3, openMeet: false, doctors: [], notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, ...over });

test('readSettings: баримт байхгүй / гэмтсэн бол аюулгүй анхны утга — горим УНТРААЛТТАЙ', () => {
  const def = { mode: 'off', minNoticeH: DEFAULT_MIN_NOTICE_H, openMeet: false, alertEmail: '', doctors: [], notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, noticeLog: [], updatedAt: 0, by: '' };
  for (const v of [undefined, null, {}, 'x', [], 5]) assert.deepEqual(readSettings(v), def, String(v));
  assert.deepEqual(MODES, ['off', 'test', 'on']);
  for (const mode of MODES) assert.equal(readSettings({ mode }).mode, mode);
  for (const mode of ['ON', 'open', true, 1, ['on'], null]) assert.equal(readSettings({ mode }).mode, 'off', String(mode));
  for (const minNoticeH of [-1, 1.5, '3', MAX_MIN_NOTICE_H + 1, null]) assert.equal(readSettings({ minNoticeH }).minNoticeH, DEFAULT_MIN_NOTICE_H);
  assert.equal(readSettings({ minNoticeH: 0 }).minNoticeH, 0);
  assert.equal(readSettings({ openMeet: 'true' }).openMeet, false);
  assert.equal(readSettings({ notices: { refund: 'богино', reschedule: '<b>HTML шошготой урт бичвэр энд байна</b>' } }).notices.refund, NOTICE_REFUND);
  for (const alertEmail of ['буруу', 7, null, ['a@b.mn']]) assert.equal(readSettings({ alertEmail }).alertEmail, '', String(alertEmail));
  assert.equal(readSettings({ alertEmail: ' Resepshn@Example.org ' }).alertEmail, 'resepshn@example.org');
  const d = readSettings({ doctors: [{ id: DOC1.toUpperCase(), name: ' Эмч\nНэг ', email: 'EMCH@Example.org' }, { id: DOC1, email: 'x@y.mn' }, { id: 'буруу', email: 'a@b.mn' }, { id: DOC2, email: 'буруу' }, null] }, ['emch@example.org']);
  assert.deepEqual(d.doctors, [{ id: DOC1, name: 'Эмч Нэг', email: 'emch@example.org', ok: true }, { id: DOC2, name: '', email: '', ok: false }]);
  assert.equal(doctorEmail(d, DOC1), 'emch@example.org');
  assert.equal(doctorEmail(d, DOC1.toUpperCase()), 'emch@example.org');
  for (const id of [DOC2, '', undefined, 'x']) assert.equal(doctorEmail(d, id), '', String(id));
});

test('эмчийн хаяг: өөрөө нэг удаа нэвтэрч байж хүчинтэй; Gmail-ийн цэг, «+» ялгаагүй; админы хаяг шууд хүчинтэй; гэмтсэн жагсаалт = хэн ч нэвтрээгүй', () => {
  const at = (email, seen) => { const s = readSettings({ doctors: [{ id: DOC1, name: 'А', email }] }, seen); return [doctorEmail(s, DOC1), savedDoctor(s, DOC1)]; };
  assert.deepEqual(at('emch@example.org', []), ['', { email: 'emch@example.org', ok: false }]);
  assert.deepEqual(at('emch@example.org', ['emhc@example.org']), ['', { email: 'emch@example.org', ok: false }]);
  assert.deepEqual(at('bat.emch+meet@gmail.com', ['batemch@gmail.com']), ['bat.emch+meet@gmail.com', { email: 'bat.emch+meet@gmail.com', ok: true }]);
  assert.deepEqual(at('hello@skinaid.mn', []), ['hello@skinaid.mn', { email: 'hello@skinaid.mn', ok: true }]);
  for (const seen of [undefined, null, 'emch@example.org', {}, [null, 7]]) assert.equal(at('emch@example.org', seen)[0], '', String(seen));
  assert.deepEqual(savedDoctor(readSettings({}), DOC1), { email: '', ok: false });
});

test('openingGaps: «Нээлттэй» болгоход дутуу зүйл бүрийг нэрлэнэ; тодорхойгүй зүйл = дутуу', () => {
  const now = META.nowMs;
  const ok = { ub: true, forms: true, google: { connected: true }, sweepAt: now - 5 * 60_000, alertEmail: 'resepshn@example.org', doctors: [{ id: DOC1, name: 'А', email: 'a@example.org', ok: true }] };
  assert.deepEqual(openingGaps(ok, now), []);
  for (const [over, want] of [
    [{ ub: false }, ['ub']], [{ doctors: null }, ['ub']], [{ forms: false }, ['forms']],
    [{ google: null }, ['google']], [{ google: { connected: false, broken: true } }, ['google']], [{ google: {} }, ['google']], [{ googleFault: 'http_401_invalid_client' }, ['google']],
    [{ sweepAt: 0 }, ['checker']], [{ sweepAt: now - SWEEP_LATE_MS }, []], [{ sweepAt: now - SWEEP_LATE_MS - 1 }, ['checker']], [{ sweepAt: NaN }, ['checker']],
    [{ doctors: [] }, ['doctors']], [{ doctors: [...ok.doctors, { id: DOC2, name: 'Б', email: '', ok: false }] }, ['doctors']],
    [{ doctors: [...ok.doctors, { id: DOC2, name: 'Б', email: 'b@example.org', ok: false }] }, ['signin']], [{ alertEmail: '' }, ['alert']],
  ]) assert.deepEqual(openingGaps({ ...ok, ...over }, now), want, JSON.stringify(over));
  assert.deepEqual(openingGaps({}, now), ['ub', 'google', 'forms', 'checker', 'alert']);
});

test('blockers: нээлттэй байхад захиалга авахаа зогсоох шалтгаан — урилга, асуумж хүргэх боломжгүй; тодорхойгүй = боломжгүй', () => {
  const now = META.nowMs;
  const ok = { google: { connected: true }, forms: true, sweepAt: now };
  assert.deepEqual(blockers(ok, now), []);
  assert.deepEqual(blockers({ ...ok, sweepAt: now - SWEEP_DEAD_MS }, now), []);
  for (const [over, want] of [
    [{ google: null }, 'google'], [{ google: { connected: false } }, 'google'], [{ google: { connected: 'yes' } }, 'google'], [{ googleFault: 'x' }, 'google'], [{ ubFault: 'key' }, 'ub'], [{ forms: false }, 'forms'], [{ forms: undefined }, 'forms'],
    [{ sweepAt: now - SWEEP_DEAD_MS - 1 }, 'checker'], [{ sweepAt: 0 }, 'checker'], [{ sweepAt: undefined }, 'checker'],
  ]) assert.deepEqual(blockers({ ...ok, ...over }, now), [want], JSON.stringify(over));
});

test('sweepHealth: Google, UB Beauty-ийн алдаа FAULT_MS үргэлжилж байж тооцогдоно; дахин холбохоос өмнөх дүн, гэмтсэн баримт хамаагүй', () => {
  const now = META.nowMs;
  const at = (over, google = { connectedAt: new Date(now - 9e9).toISOString() }) => sweepHealth({ at: now, googleAt: now - 60_000, google: 'http_401_invalid_client', googleBad: now - FAULT_MS, ...over }, google, now);
  assert.deepEqual(at({}), { sweepAt: now, googleFault: 'http_401_invalid_client', ubFault: '' });
  assert.equal(at({ google: '' }).googleFault, 'unknown');
  for (const over of [{ googleBad: now - FAULT_MS + 1 }, { googleBad: 0 }, { googleBad: undefined }, { googleBad: 'x' }, { googleAt: undefined }]) assert.equal(at(over).googleFault, '', JSON.stringify(over));
  assert.equal(at({}, { connectedAt: new Date(now - 60_000).toISOString() }).googleFault, '', 'шалгасны дараа дахин холбосон');
  for (const google of [null, {}, { connectedAt: null }, { connectedAt: 'x' }]) assert.equal(at({}, google).googleFault, 'http_401_invalid_client');
  // UB Beauty: Google-ийг дахин холбосон эсэхээс үл хамаарна
  for (const [over, want] of [[{ ub: 'key', ubBad: now - FAULT_MS }, 'key'], [{ ub: '', ubBad: now - FAULT_MS }, 'unknown'], [{ ub: 'network', ubBad: now - FAULT_MS + 1 }, ''], [{ ub: 'ok', ubBad: 0 }, ''], [{ ub: 'key' }, '']]) {
    assert.equal(at(over, { connectedAt: new Date(now).toISOString() }).ubFault, want, JSON.stringify(over));
  }
  for (const junk of [null, undefined, 'x', [], { at: 'x', googleBad: -1, ubBad: 'x' }]) assert.deepEqual(sweepHealth(junk, null, now), { sweepAt: 0, googleFault: '', ubFault: '' });
});

test('cleanSettings: зөв утгыг хадгална (хэн, хэзээ); буруу утга бүрт талбарын нэр', () => {
  const prev = readSettings({});
  const r = cleanSettings(good({ alertEmail: ' Resepshn@Example.org ', doctors: [{ id: DOC1, name: 'Эмч Нэг', email: ' Emch@Example.org ' }, { id: DOC2, name: 'Эмч Хоёр', email: '' }] }), prev, META);
  assert.deepEqual(r.data, {
    v: 1, mode: 'test', minNoticeH: 3, openMeet: false, alertEmail: 'resepshn@example.org', doctors: [{ id: DOC1, name: 'Эмч Нэг', email: 'emch@example.org' }],
    notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, noticeLog: [], updatedAt: META.nowMs, by: META.by,
  }, 'хаяггүй эмч хадгалагдахгүй');
  assert.equal(cleanSettings(good({ mode: 'on' }), prev, META).data.mode, 'on', 'бэлэн эсэхийг visits-admin.js шалгана');
  // Шинэчлэгдэхээс өмнө нээсэн админы хуудас «Мэдэгдэл авах хаяг»-ийг илгээдэггүй: хадгалсан нь чимээгүй алга болохгүй; хоосолсон бол хоосорно
  const { alertEmail: _, ...old } = good();
  for (const [v, want] of [[old, 'resepshn@example.org'], [good({ alertEmail: '' }), ''], [good({ alertEmail: null }), 'resepshn@example.org']]) assert.equal(cleanSettings(v, readSettings(r.data), META).data.alertEmail, want);
  const bad = (over) => cleanSettings(good(over), prev, META);
  for (const [over, error, field] of [
    [{ mode: 'x' }, 'bad_settings', 'mode'], [{ mode: undefined }, 'bad_settings', 'mode'],
    [{ minNoticeH: -1 }, 'bad_settings', 'minNoticeH'], [{ minNoticeH: 73 }, 'bad_settings', 'minNoticeH'], [{ minNoticeH: '3' }, 'bad_settings', 'minNoticeH'], [{ minNoticeH: 2.5 }, 'bad_settings', 'minNoticeH'],
    [{ openMeet: 1 }, 'bad_settings', 'openMeet'],
    [{ notices: { refund: '', reschedule: NOTICE_RESCHEDULE } }, 'bad_settings', 'refund'], [{ notices: { refund: NOTICE_REFUND, reschedule: 'x'.repeat(NOTICE_LIMITS.max + 1) } }, 'bad_settings', 'reschedule'],
    [{ notices: { refund: 'Төлбөрийг <a href=x>буцаахгүй</a> болно шүү', reschedule: NOTICE_RESCHEDULE } }, 'bad_settings', 'refund'],
    [{ notices: undefined }, 'bad_settings', 'refund'],
    [{ doctors: 'x' }, 'bad_settings', 'doctors'], [{ doctors: [{ id: 'буруу', email: 'a@b.mn' }] }, 'bad_settings', 'doctors'], [{ doctors: [{ id: DOC1, email: 'a@b.mn' }, { id: DOC1, email: 'c@d.mn' }] }, 'bad_settings', 'doctors'],
    [{ doctors: Array.from({ length: MAX_DOCTORS + 1 }, () => ({ id: DOC1 })) }, 'bad_settings', 'doctors'],
    [{ doctors: [{ id: DOC1, email: 'буруу хаяг' }] }, 'bad_email', DOC1], [{ alertEmail: 'resepshn' }, 'bad_email', 'alertEmail'],
    [{ doctors: [{ id: DOC1, email: 'Sales.SkinAid+x@gmail.com' }] }, 'sender_email', DOC1],
    [{ doctors: [{ id: DOC1, email: 'bat.emch@gmail.com' }, { id: DOC2, email: 'batemch@gmail.com' }] }, 'dup_email', DOC2],
  ]) assert.deepEqual(bad(over), { error, field }, JSON.stringify(over).slice(0, 80));
  for (const alertEmail of ['', '  ', undefined, null]) assert.equal(cleanSettings(good({ alertEmail }), prev, META).data.alertEmail, '', String(alertEmail));
  // Админ (бүгдийг хардаг) хаягийг хоёр эмчид тавьж болно: эмнэлгийн нэг төхөөрөмж
  assert.equal(cleanSettings(good({ doctors: [DOC1, DOC2].map((id) => ({ id, email: 'hello@skinaid.mn' })) }), prev, META).data.doctors.length, 2);
  for (const v of [null, undefined, 'x', []]) assert.equal(cleanSettings(v, prev, META).error, 'bad_settings');
});

test('мэдэгдлийн хувилбар: бичвэр өөрчлөгдвөл уншсан хувилбар нь 24 цаг хүчинтэй (маягт бөглөж байсан зочин гацахгүй); танихгүй, хуучирсан хувилбар → null', () => {
  let s = readSettings({});
  let at = META.nowMs;
  const first = noticeRev(s.notices);
  assert.match(first, /^[0-9a-f]{12}$/);
  assert.deepEqual(noticesByRev(s, first, at), { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE });
  const text = (n) => `Төлсөн төлбөрийг буцаан олгохгүй. Хувилбар ${n}.`;
  const save = (refund) => { const r = cleanSettings(good({ notices: { refund, reschedule: NOTICE_RESCHEDULE } }), s, { ...META, nowMs: at }); s = readSettings(r.data); };
  save(text(1));
  assert.notEqual(noticeRev(s.notices), first);
  assert.equal(noticesByRev(s, noticeRev(s.notices), at).refund, text(1));
  assert.equal(noticesByRev(s, first, at + NOTICE_GRACE_MS).refund, NOTICE_REFUND, 'өмнөх хувилбар');
  assert.equal(noticesByRev(s, first, at + NOTICE_GRACE_MS + 1), null, 'хэд хоног нээлттэй байсан таб → шинэ бичвэрийг уншуулна');
  assert.equal(noticesByRev(s, noticeRev(s.notices), at + 400 * NOTICE_GRACE_MS).refund, text(1), 'одоогийн бичвэр хугацаагүй');
  // Бичвэр өөрчлөөгүй хадгалалт бүртгэл нэмэхгүй
  save(text(1));
  assert.equal(s.noticeLog.length, 1);
  // Буцааж тавиад дахин сольсон: хамгийн сүүлд солигдсон цагаас нь тоолно
  at += 10 * NOTICE_GRACE_MS;
  save(NOTICE_REFUND);
  at += 10 * NOTICE_GRACE_MS;
  save(text(1));
  assert.equal(noticesByRev(s, first, at + 1).refund, NOTICE_REFUND);
  for (let i = 2; i < 20; i += 1) save(text(i));
  assert.equal(s.noticeLog.length, NOTICE_LOG);
  assert.equal(noticesByRev(s, first, at), null, 'хэт олон өөрчлөлт → хамгийн хуучин нь хасагдана');
  for (const v of ['', 'x', undefined, null, {}]) assert.equal(noticesByRev(s, v, at), null);
});

test('түлхүүрүүд: захиалга бүрд өөр, хувилбартай; өөр захиалга / хувилбар / эх түлхүүр / зориулалтад таарахгүй', () => {
  const K = 'k'.repeat(40);
  const id = '11111111-2222-4333-8444-555555555555';
  const t = customerToken(K, id, 1);
  assert.match(t, /^1\.[A-Za-z0-9_-]{43}$/);
  assert.equal(readCustomerToken(K, id, t), 1);
  assert.equal(readCustomerToken(K, id, customerToken(K, id, 7)), 7);
  assert.equal(readCustomerToken(K, id.replace('1', '2'), t), 0, 'өөр захиалга');
  assert.equal(readCustomerToken('z'.repeat(40), id, t), 0, 'өөр эх түлхүүр');
  assert.equal(readCustomerToken(K, id, t.replace(/^1/, '2')), 0, 'хувилбарыг гараар сольсон');
  for (const v of ['', null, undefined, 1, {}, [t], `${t}x`, t.slice(2), `0${t}`, '1.', `99999${t.slice(1)}`]) assert.equal(readCustomerToken(K, id, v), 0, String(v).slice(0, 20));
  const link = testKey(K);
  assert.match(link, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(testKeyOk(K, link), true);
  assert.equal(testKeyOk('z'.repeat(40), link), false);
  for (const v of ['', null, undefined, t, t.slice(2), link.slice(1), `${link}=`]) assert.equal(testKeyOk(K, v), false, String(v).slice(0, 20));
  // Туршилтын холбоос захиалга руу хандах эрх БИШ
  assert.equal(readCustomerToken(K, id, `1.${link}`), 0);
});
