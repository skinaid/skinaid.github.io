// node --test 'tools/test/*.test.mjs' — admin/lib.js (захиалгын жагсаалтын цаг, бүлэг, хайлт)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// admin/lib.js нь package.json-гүй .js ES module — Node-ийн синтакс таних (20.19+/22.7+)-аас хамаарахгүйн тулд data: URL-ээр
const src = readFileSync(new URL('../../admin/lib.js', import.meta.url), 'utf8');
const {
  dayKey, dayGroup, relTime, normSearch, matchBooking, telHref,
  isOnline, ubBadge, ubPayText, liveErrorText, withLive, apptText, liveTargets,
} = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));

// 2026-11-24 15:00 Улаанбаатар = 07:00 UTC
const NOW = Date.UTC(2026, 10, 24, 7, 0, 0);
const at = (y, m, d, h, mi = 0) => Date.UTC(y, m - 1, d, h - 8, mi);   // УБ цаг → ms

test('dayKey uses Ulaanbaatar time zone', () => {
  assert.equal(dayKey(at(2026, 11, 24, 0, 30)), '2026-11-24');   // UTC-ээр 11-23
  assert.equal(dayKey(at(2026, 11, 23, 23, 59)), '2026-11-23');
});

test('dayGroup: today, yesterday, last 7 days, older (calendar days, not 24h windows)', () => {
  assert.equal(dayGroup(at(2026, 11, 24, 0, 5), NOW).key, 'today');
  assert.equal(dayGroup(at(2026, 11, 23, 23, 50), NOW).key, 'yesterday');
  assert.equal(dayGroup(at(2026, 11, 18, 9), NOW).key, 'week');
  assert.equal(dayGroup(at(2026, 11, 17, 9), NOW).key, 'older');
  assert.equal(dayGroup(at(2026, 11, 25, 9), NOW).key, 'today');   // цаг зөрүүтэй ирээдүй → өнөөдөр
});

test('relTime: short Mongolian relative labels', () => {
  assert.equal(relTime(NOW - 20e3, NOW), 'дөнгөж сая');
  assert.equal(relTime(NOW - 5 * 60e3, NOW), '5 мин өмнө');
  assert.equal(relTime(NOW - 3 * 3600e3, NOW), '3 цагийн өмнө');
  assert.equal(relTime(at(2026, 11, 23, 14, 5), NOW), 'өчигдөр 14:05');
  assert.equal(relTime(at(2026, 11, 20, 9, 30), NOW), '11-20 09:30');
  assert.equal(relTime(at(2025, 12, 31, 9), NOW), '2025-12-31');
  assert.equal(relTime(0, NOW), '—');
});

test('search: case, ү/ө/ё, spaces and dashes in phones; digits-only phone search', () => {
  assert.equal(normSearch('Б.Анударь  9911-2233'), 'банударь99112233');
  const b = { name: 'Б.Анударь', phone: '9911-2233', service: 'Батганы эмчилгээ', message: '', note: 'Утсаар ярьсан' };
  assert.ok(matchBooking(b, 'анударь'));
  assert.ok(matchBooking(b, '99112233'));
  assert.ok(matchBooking(b, '9911 2233'));
  assert.ok(matchBooking(b, '2233'));
  assert.ok(matchBooking(b, 'батга'));
  assert.ok(matchBooking({ ...b, name: 'Мөнхзул' }, 'монхзул'));
  assert.ok(matchBooking(b, 'утсаар'));
  assert.ok(!matchBooking(b, 'ботокс'));
  assert.ok(matchBooking(b, '   '));
  assert.ok(!matchBooking(b, 'Болд 9911'), 'letters + digits must not fall back to phone digits');
  assert.ok(!matchBooking(b, 'ь99'), 'no match across field boundaries');
  assert.ok(matchBooking(b, '+976 9911'.slice(5)));
});

test('telHref', () => {
  assert.equal(telHref('7600-0505'), 'tel:+97676000505');
  assert.equal(telHref('+976 7600 0505'), 'tel:+97676000505');
  assert.equal(telHref('976 7600 0505'), 'tel:+97676000505');
});

// ── Онлайн (UB Beauty) захиалгын мөр: Firestore-ийн нэр-утасгүй хуулбар + серверээс уншсан «амьд» утга ──────────
// Бүх нэр, утас, дугаар ЗОХИОМОЛ.
const UB1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const COPY = { id: `ub_${UB1}`, source: 'ub', status: 'new', ubId: UB1, service: 'Арьсны үзлэг', date: '2026-11-26', time: '10:30', doctor: 'Туршилт Эмч' };
const LIVE = { found: true, status: 'confirmed', date: '2026-11-26', time: '10:30', service: 'Арьсны үзлэг, оношлогоо', doctor: 'Туршилт Эмч', payStatus: 'paid', amount: 20000, name: 'Зохиомол Нэр', phone: '88000001' };

test('isOnline: зөвхөн source "ub" (нөөц маягтын хүсэлт, хоосон утга биш)', () => {
  assert.equal(isOnline(COPY), true);
  assert.equal(isOnline({ source: 'web' }), false);
  assert.equal(isOnline({}), false);
  assert.equal(isOnline(null), false);
});

test('ubBadge: UB Beauty-ийн төлөв + төлбөр → тэмдэг (өнгө, текст); уншаагүй / алдаа / олдоогүй тусдаа', () => {
  const badge = (live) => { const x = ubBadge(live); return `${x.tone}:${x.text}`; };
  assert.equal(badge(undefined), 'idle:Төлөв уншаагүй');
  assert.equal(badge({ loading: true }), 'loading:Шалгаж байна…');
  assert.equal(badge({ error: 'network' }), 'err:Төлөв уншигдсангүй');
  assert.equal(badge({ found: false }), 'warn:UB Beauty-д олдсонгүй');
  assert.equal(badge(LIVE), 'ok:Баталгаажсан · төлсөн');
  assert.equal(badge({ ...LIVE, payStatus: null }), 'ok:Баталгаажсан');
  assert.equal(badge({ ...LIVE, status: 'pending_payment', payStatus: 'pending' }), 'wait:Төлбөр хүлээж буй');
  assert.equal(badge({ ...LIVE, status: 'pending_confirmation', payStatus: null }), 'wait:Ресепшн батлаагүй');
  assert.equal(badge({ ...LIVE, status: 'cancelled', payStatus: 'cancelled' }), 'off:Төлөөгүй · цуцлагдсан');
  assert.equal(badge({ ...LIVE, status: 'cancelled', payStatus: 'expired' }), 'off:Төлөөгүй · цуцлагдсан');
  assert.equal(badge({ ...LIVE, status: 'cancelled', payStatus: null }), 'off:Цуцлагдсан');
  // Мөнгө орсон мөртлөө цуцлагдсан — анхаарах ёстой (warn)
  assert.equal(badge({ ...LIVE, status: 'cancelled', payStatus: 'refund_required' }), 'warn:Цуцлагдсан · буцаан олгох');
  assert.equal(badge({ ...LIVE, status: 'cancelled', payStatus: 'paid' }), 'warn:Цуцлагдсан · төлбөр төлсөн');
  assert.equal(badge({ ...LIVE, status: 'unknown' }), 'idle:Төлөв тодорхойгүй');
  // Алдаатай мөрд хуучин утга үлдсэн ч алдааг харуулна (худал «баталгаажсан» гэхгүй)
  assert.equal(badge({ ...LIVE, error: 'ub' }), 'err:Төлөв уншигдсангүй');
});

test('ubPayText: төлбөрийн мөр; урьдчилгаагүй / уншаагүй үед хоосон', () => {
  assert.equal(ubPayText(LIVE), 'Төлөгдсөн ₮20,000');
  assert.equal(ubPayText({ ...LIVE, payStatus: 'pending' }), 'Хүлээгдэж буй ₮20,000');
  assert.equal(ubPayText({ ...LIVE, payStatus: 'refund_required', amount: 30000 }), 'Буцаан олгох шаардлагатай ₮30,000');
  assert.equal(ubPayText({ ...LIVE, payStatus: 'refunded', amount: null }), 'Буцаан олгосон');
  assert.equal(ubPayText({ ...LIVE, payStatus: 'expired' }), 'Хугацаа дууссан — төлөөгүй');
  assert.equal(ubPayText({ ...LIVE, payStatus: 'cancelled' }), 'Цуцлагдсан — төлөөгүй');
  for (const none of [undefined, null, { loading: true }, { error: 'ub' }, { found: false }, { ...LIVE, payStatus: null }, { ...LIVE, payStatus: 'weird' }, { ...LIVE, payStatus: 'constructor' }]) {
    assert.equal(ubPayText(none), '', JSON.stringify(none));
  }
});

test('liveErrorText: код бүрд ойлгомжтой шалтгаан; үл мэдэгдэх код → ерөнхий мөр', () => {
  const codes = ['network', 'client_timeout', 'key', 'not_configured', 'paused', 'rate', 'no_server', 'unauthorized', 'forbidden', 'auth_unavailable'];
  const texts = codes.map(liveErrorText);
  assert.equal(new Set(texts).size, codes.length, 'код бүр өөр тайлбартай');
  const generic = liveErrorText('ub');
  assert.equal(liveErrorText('whatever'), generic);
  assert.equal(liveErrorText(undefined), generic);
  assert.equal(liveErrorText('constructor'), generic, 'Object.prototype-ийн нэр код биш');
  assert.ok(!texts.includes(generic));
  for (const t of [...texts, generic]) assert.ok(t.length > 10 && !/undefined|\[object/.test(t));
});

test('withLive: нэр, утас ЗӨВХӨН амьд утгаас; цаг UB Beauty-д өөрчлөгдсөн бол амьд утга давуу + moved', () => {
  // Амьд утга уншаагүй / алдаа / олдоогүй: нэр, утас хоосон, хуулбарын цаг хэвээр
  for (const live of [undefined, { loading: true }, { error: 'network' }, { found: false }]) {
    const v = withLive(COPY, live);
    assert.deepEqual([v.name, v.phone, v.date, v.time, v.doctor, v.service, v.moved], ['', '', '2026-11-26', '10:30', 'Туршилт Эмч', 'Арьсны үзлэг', false]);
  }
  // Хуулбарт (санамсаргүй) нэр, утас байсан ч харуулахгүй — эх сурвалж зөвхөн UB Beauty
  assert.deepEqual([withLive({ ...COPY, name: 'Хуучин', phone: '99000000' }, undefined).name, withLive({ ...COPY, phone: '99000000' }, undefined).phone], ['', '']);
  const v = withLive(COPY, LIVE);
  assert.deepEqual([v.name, v.phone, v.moved], ['Зохиомол Нэр', '88000001', false]);
  assert.equal(v.service, 'Арьсны үзлэг', 'үйлчилгээ — захиалах үеийн нэр (хуулбар)');
  assert.equal(v.id, COPY.id);
  // Ресепшн цагийг зөөсөн
  const m = withLive(COPY, { ...LIVE, date: '2026-11-27', time: '14:00', doctor: 'Өөр Эмч' });
  assert.deepEqual([m.date, m.time, m.doctor, m.moved], ['2026-11-27', '14:00', 'Өөр Эмч', true]);
  assert.equal(withLive(COPY, { ...LIVE, time: '11:00' }).moved, true);
  // Амьд утгад огноо/цаг хоосон (хэлбэр таараагүй) → хуулбарынх, «зөөгдсөн» гэхгүй
  const e = withLive(COPY, { ...LIVE, date: '', time: '', doctor: '' });
  assert.deepEqual([e.date, e.time, e.doctor, e.moved], ['2026-11-26', '10:30', 'Туршилт Эмч', false]);
  // Оролтыг өөрчлөхгүй
  assert.equal(COPY.name, undefined);
});

test('apptText: энэ жил «11-26 10:30», өөр жил бүтэн огноо, огноо буруу бол цаг л', () => {
  assert.equal(apptText('2026-11-26', '10:30', NOW), '11-26 10:30');
  assert.equal(apptText('2027-01-05', '09:00', NOW), '2027-01-05 09:00');
  assert.equal(apptText('2026-11-26', '', NOW), '11-26');
  assert.equal(apptText('', '10:30', NOW), '10:30');
  assert.equal(apptText(undefined, undefined, NOW), '');
});

test('liveTargets: автоматаар уншуулах онлайн мөр — цаг нь өчигдрөөс хойш, давхардалгүй, дээд тоотой; хүсэлтийн мөр орохгүй', () => {
  const row = (n, date, over = {}) => ({ ...COPY, id: `ub_${n}`, ubId: `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`, date, ...over });
  const rows = [
    row(1, '2026-11-30'),                       // ирэх
    { id: 'w1', source: 'web', name: 'Зохиомол', phone: '88000002', service: 'Үзлэг', date: '2026-11-30', status: 'new' },
    row(2, '2026-11-24'),                       // өнөөдөр
    row(3, '2026-11-23'),                       // өчигдөр — орно
    row(4, '2026-11-22'),                       // уржигдар — нээхэд л уншина
    row(5, ''),                                 // огноогүй
    row(1, '2026-11-30', { id: 'ub_dup' }),     // ижил дугаар
    row(6, '2026-11-25', { ubId: '' }),
    row(7, '2026-11-25', { ubId: 42 }),
  ];
  const id = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
  assert.deepEqual(liveTargets(rows, NOW), [id(1), id(2), id(3)]);
  assert.deepEqual(liveTargets(rows, NOW, 2), [id(1), id(2)]);
  assert.deepEqual(liveTargets([], NOW), []);
  // Шөнө дундын ойролцоо ч УБ-ын өдрөөр
  assert.deepEqual(liveTargets([row(4, '2026-11-22')], at(2026, 11, 23, 0, 10)), [id(4)]);
});

test('matchBooking (онлайн мөр): мэргэжилтэн, цаг авсан огноо/цаг, амьд нэр/утсаар хайна; хүсэлтийн мөрд эдгээр талбар хайгдахгүй', () => {
  const v = withLive(COPY, LIVE);
  assert.ok(matchBooking(v, 'зохиомол'));
  assert.ok(matchBooking(v, '8800 0001'));
  assert.ok(matchBooking(v, '0001'));
  assert.ok(matchBooking(v, 'туршилт эмч'));
  assert.ok(matchBooking(v, '11-26'));
  assert.ok(matchBooking(v, '10:30'));
  assert.ok(matchBooking(v, 'үзлэг'));
  assert.ok(!matchBooking(v, 'ботокс'));
  // Амьд утга уншаагүй мөр: нэр, утсаар олдохгүй (байхгүй), үйлчилгээ / мэргэжилтнээр олдоно
  const bare = withLive(COPY, undefined);
  assert.ok(!matchBooking(bare, 'зохиомол'));
  assert.ok(!matchBooking(bare, '88000001'));
  assert.ok(matchBooking(bare, 'туршилт'));
  // Нөөц маягтын хүсэлтэд doctor / time талбар байсан ч хайлтад орохгүй (хуучин зан хэвээр)
  assert.ok(!matchBooking({ source: 'web', name: 'А', phone: '88000003', service: 'Үзлэг', doctor: 'Туршилт Эмч', time: '10:30' }, 'туршилт'));
});
