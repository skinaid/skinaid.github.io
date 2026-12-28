// «Онлайн үзлэг» — модулийн тохиргоо (api/_lib/consult/settings.js) ба түлхүүрүүд (tokens.js): анхны утга = УНТРААЛТТАЙ, «Нээлттэй» горимыг
// энэ шатанд хүлээж авахгүй, эмчийн хаяг, мэдэгдлийн бичвэрийн хувилбар; захиалгын түлхүүрийг өөр захиалга, өөр зориулалтад
// хэрэглэх боломжгүй. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSettings, DEFAULT_MIN_NOTICE_H, doctorEmail, MAX_DOCTORS, MAX_MIN_NOTICE_H, MODES, NOTICE_GRACE_MS, NOTICE_LIMITS, NOTICE_LOG, noticeRev, noticesByRev, openingGaps, readSettings, SWEEP_LATE_MS,
} from '../../api/_lib/consult/settings.js';
import { NOTICE_REFUND, NOTICE_RESCHEDULE } from '../../api/_lib/consult/texts.js';
import { customerToken, readCustomerToken, testKey, testKeyOk } from '../../api/_lib/consult/tokens.js';

const DOC1 = '8bf02f98-96a1-4f7b-8c64-fac6d0ff6af8';
const DOC2 = '8545893f-510b-4d53-8dda-f09a2a0cb45d';
const META = { nowMs: Date.parse('2027-01-05T02:00:00Z'), by: 'hello@skinaid.mn' };
const good = (over = {}) => ({ mode: 'test', minNoticeH: 3, openMeet: false, doctors: [], notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, ...over });

test('readSettings: баримт байхгүй / гэмтсэн бол аюулгүй анхны утга — горим УНТРААЛТТАЙ', () => {
  const def = { mode: 'off', minNoticeH: DEFAULT_MIN_NOTICE_H, openMeet: false, doctors: [], notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, noticeLog: [], updatedAt: 0, by: '' };
  for (const v of [undefined, null, {}, 'x', [], 5]) assert.deepEqual(readSettings(v), def, String(v));
  assert.deepEqual(MODES, ['off', 'test', 'on']);
  for (const mode of MODES) assert.equal(readSettings({ mode }).mode, mode);
  for (const mode of ['ON', 'open', true, 1, ['on'], null]) assert.equal(readSettings({ mode }).mode, 'off', String(mode));
  for (const minNoticeH of [-1, 1.5, '3', MAX_MIN_NOTICE_H + 1, null]) assert.equal(readSettings({ minNoticeH }).minNoticeH, DEFAULT_MIN_NOTICE_H);
  assert.equal(readSettings({ minNoticeH: 0 }).minNoticeH, 0);
  assert.equal(readSettings({ openMeet: 'true' }).openMeet, false);
  assert.equal(readSettings({ notices: { refund: 'богино', reschedule: '<b>HTML шошготой урт бичвэр энд байна</b>' } }).notices.refund, NOTICE_REFUND);
  const d = readSettings({ doctors: [{ id: DOC1.toUpperCase(), name: ' Эмч\nНэг ', email: 'EMCH@Example.org' }, { id: DOC1, email: 'x@y.mn' }, { id: 'буруу', email: 'a@b.mn' }, { id: DOC2, email: 'буруу' }, null] });
  assert.deepEqual(d.doctors, [{ id: DOC1, name: 'Эмч Нэг', email: 'emch@example.org' }, { id: DOC2, name: '', email: '' }]);
  assert.equal(doctorEmail(d, DOC1), 'emch@example.org');
  assert.equal(doctorEmail(d, DOC1.toUpperCase()), 'emch@example.org');
  for (const id of [DOC2, '', undefined, 'x']) assert.equal(doctorEmail(d, id), '', String(id));
});

test('openingGaps: «Нээлттэй» болгоход дутуу зүйл бүрийг нэрлэнэ; тодорхойгүй зүйл = дутуу', () => {
  const now = META.nowMs;
  const ok = { ub: true, forms: true, google: { connected: true }, sweepAt: now - 5 * 60_000, doctors: [{ id: DOC1, name: 'А', email: 'a@example.org' }] };
  assert.deepEqual(openingGaps(ok, now), []);
  for (const [over, want] of [
    [{ ub: false }, ['ub']], [{ doctors: null }, ['ub']], [{ forms: false }, ['forms']],
    [{ google: null }, ['google']], [{ google: { connected: false, broken: true } }, ['google']], [{ google: {} }, ['google']],
    [{ sweepAt: 0 }, ['checker']], [{ sweepAt: now - SWEEP_LATE_MS }, []], [{ sweepAt: now - SWEEP_LATE_MS - 1 }, ['checker']], [{ sweepAt: NaN }, ['checker']],
    [{ doctors: [] }, ['doctors']], [{ doctors: [...ok.doctors, { id: DOC2, name: 'Б', email: '' }] }, ['doctors']],
  ]) assert.deepEqual(openingGaps({ ...ok, ...over }, now), want, JSON.stringify(over));
  assert.deepEqual(openingGaps({}, now), ['ub', 'google', 'forms', 'checker']);
});

test('cleanSettings: зөв утгыг хадгална (хэн, хэзээ); буруу утга бүрт талбарын нэр', () => {
  const prev = readSettings({});
  const r = cleanSettings(good({ doctors: [{ id: DOC1, name: 'Эмч Нэг', email: ' Emch@Example.org ' }, { id: DOC2, name: 'Эмч Хоёр', email: '' }] }), prev, META);
  assert.deepEqual(r.data, {
    v: 1, mode: 'test', minNoticeH: 3, openMeet: false, doctors: [{ id: DOC1, name: 'Эмч Нэг', email: 'emch@example.org' }],
    notices: { refund: NOTICE_REFUND, reschedule: NOTICE_RESCHEDULE }, noticeLog: [], updatedAt: META.nowMs, by: META.by,
  }, 'хаяггүй эмч хадгалагдахгүй');
  assert.equal(cleanSettings(good({ mode: 'on' }), prev, META).data.mode, 'on', 'бэлэн эсэхийг visits-admin.js шалгана');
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
    [{ doctors: [{ id: DOC1, email: 'буруу хаяг' }] }, 'bad_email', DOC1],
  ]) assert.deepEqual(bad(over), { error, field }, JSON.stringify(over).slice(0, 80));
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
