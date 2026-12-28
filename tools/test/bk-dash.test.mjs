import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, monthEnd, payJourney, dashState, dashRows, dashStats, ranked, niceScale, addDays, weekday, payKind } from '../../admin/bk-dash-lib.js';

// 2026-12-11 14:00 Улаанбаатар (UTC+8)
const NOW = Date.UTC(2026, 11, 11, 6, 0);
const ms = (day, h = 12) => Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), h - 8);
const ts = (day, h) => ({ toMillis: () => ms(day, h) });
const msOf = (t) => (t && t.toMillis ? t.toMillis() : null);
const U = (n) => `0000000${n}-0000-0000-0000-000000000000`.slice(-36);

test('Огнооны туслах: хоног нэмэх, гараг', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(weekday('2026-12-11'), 'Баасан');
});

test('Төлөв: онлайн мөр зөвхөн UB Beauty-д олдсон амьд утгаар, хүсэлт өөрийн төлвөөр', () => {
  const on = { source: 'ub', ubId: U(1) };
  assert.equal(dashState(on, undefined), 'unknown');
  assert.equal(dashState(on, { loading: true }), 'unknown');
  assert.equal(dashState(on, { found: false }), 'unknown');
  assert.equal(dashState(on, { found: true, status: 'confirmed', payStatus: 'paid' }), 'confirmed');
  assert.equal(dashState(on, { found: true, status: 'pending_payment' }), 'pending');
  // Төлбөрийн хугацаа дуусаж автоматаар цуцлагдсан = «төлөөгүй», жинхэнэ цуцлалтаас тусдаа
  assert.equal(dashState(on, { found: true, status: 'cancelled', payStatus: 'expired' }), 'expired');
  assert.equal(dashState(on, { found: true, status: 'cancelled', payStatus: 'cancelled' }), 'expired');
  assert.equal(dashState(on, { found: true, status: 'cancelled', payStatus: 'refund_required' }), 'cancelled');
  assert.equal(dashState(on, { found: true, status: 'cancelled' }), 'cancelled');
  // Уншилт алдаатай ч өмнөх олдсон утга хадгалагдсан бол түүгээр
  assert.equal(dashState(on, { found: true, status: 'confirmed', error: 'network' }), 'confirmed');
  assert.equal(dashState({ source: 'web', status: 'new' }), 'pending');
  assert.equal(dashState({ status: 'contacted' }), 'pending');
  assert.equal(dashState({ status: 'cancelled' }), 'cancelled');
});

test('Мөр: амьд утгын цаг, мэргэжилтэн давуу; нэр, утас мөрөнд орохгүй', () => {
  const [r] = dashRows([{ id: 'a', source: 'ub', ubId: U(1), createdAt: ts('2026-12-10', 23), date: '2026-12-12', service: 'Арьсны үзлэг', doctor: 'Б.А' }],
    () => ({ found: true, status: 'confirmed', date: '2026-12-13', doctor: 'Э.Ө', name: 'Нэр', phone: '99112233' }), msOf);
  assert.equal(r.createdDay, '2026-12-10');
  assert.equal(r.date, '2026-12-13');
  assert.equal(r.doctor, 'Э.Ө');
  assert.equal(r.state, 'confirmed');
  assert.ok(!('name' in r) && !('phone' in r));
  // Улаанбаатарын шөнө дунд: UTC-ээр өмнөх өдөр ч УБ-аар дараагийн өдөр
  const [late] = dashRows([{ id: 'b', status: 'new', createdAt: { toMillis: () => Date.UTC(2026, 11, 10, 16, 30) } }], undefined, msOf);
  assert.equal(late.createdDay, '2026-12-11');
});

test('Тойм: хугацаа, өдрийн багана, төлөв, ирэх цаг', () => {
  const live = new Map([[U(1), { found: true, status: 'confirmed' }], [U(2), { found: true, status: 'cancelled' }], [U(7), { found: true, status: 'cancelled', payStatus: 'expired' }]]);
  const rows = dashRows([
    { id: '1', source: 'ub', ubId: U(1), createdAt: ts('2026-12-11'), date: '2026-12-12', service: 'Үзлэг', doctor: 'А' },
    { id: '2', source: 'ub', ubId: U(2), createdAt: ts('2026-12-11'), date: '2026-12-12', service: 'Үзлэг', doctor: 'Б' },
    { id: '3', source: 'ub', ubId: U(3), createdAt: ts('2026-12-05'), date: '2026-12-08', service: 'Лазер', doctor: 'А' },
    { id: '4', status: 'new', createdAt: ts('2026-12-10'), service: 'Батга' },
    { id: '5', status: 'confirmed', createdAt: ts('2026-11-20'), service: 'Батга' },   // 7 хоногийн гадна
    { id: '6', source: 'ub', ubId: 'bad', createdAt: ts('2026-12-09'), date: '2026-12-20', service: 'Үзлэг' },
    { id: '7', source: 'ub', ubId: U(7), createdAt: ts('2026-12-08'), date: '2026-12-13', service: 'Лазер', doctor: 'Б' },
  ], (id) => live.get(id), msOf);
  const s = dashStats(rows, { days: 7, now: NOW });
  assert.equal(s.start, '2026-12-05');
  assert.equal(s.total, 6);
  assert.deepEqual([s.online, s.web], [5, 1]);
  assert.equal(s.buckets.length, 7);
  assert.deepEqual(s.buckets.at(-1), { from: '2026-12-11', to: '2026-12-11', online: 2, web: 0 });
  assert.deepEqual(s.status, { confirmed: 1, pending: 1, expired: 1, cancelled: 1, unknown: 2 });
  assert.equal(s.cancelRate, 1 / 4);
  assert.equal(s.expiredRate, 1 / 4);
  assert.deepEqual(s.unknownIds, [U(3)]);   // хэлбэр буруу дугаар уншуулахгүй
  live.set(U(3), { found: false });
  assert.deepEqual(dashStats(dashRows([{ id: '3', source: 'ub', ubId: U(3), createdAt: ts('2026-12-05') }], (id) => live.get(id), msOf), { days: 7, now: NOW }).unknownIds, []);   // олдоогүйг дахин уншуулахгүй
  // Цуцлагдсан 12-12-ны, төлөөгүй 12-13-ны цаг тоологдохгүй; хүсэлт огноогүй
  assert.equal(s.upcoming[1].count, 1);
  assert.equal(s.upcoming[2].count, 0);
  assert.equal(s.upcoming[9].count, 1);
  assert.equal(s.next7, 1);
  assert.deepEqual(s.services.map((x) => [x.label, x.count]), [['Үзлэг', 3], ['Лазер', 2], ['Батга', 1]]);
  assert.equal(s.noDoctor, 2);
  assert.equal(s.prev, 0);   // өмнөх 7 хоног (11-28…12-04) хоосон; №5 (11-20) түүнээс ч өмнө
});

test('90 хоног: 7 хоногоор бүлэглэнэ, эхний бүлэг хугацааны эхэнд тасарна', () => {
  const s = dashStats([], { days: 90, now: NOW });
  assert.equal(s.step, 7);
  assert.equal(s.buckets.at(-1).to, '2026-12-11');
  assert.equal(s.buckets.at(-1).from, '2026-12-05');
  assert.equal(s.buckets[0].from, s.start);
  assert.equal(s.buckets.length, 13);
});

test('Хязгаарт хүрсэн ачаалал: өмнөх хугацаа дутуу бол харьцуулахгүй', () => {
  const rows = dashRows([{ id: 'x', status: 'new', createdAt: ts('2026-12-01') }, { id: 'y', status: 'new', createdAt: ts('2026-11-20') }], undefined, msOf);
  const s = dashStats(rows, { days: 30, now: NOW, capped: true });
  assert.equal(s.complete, false);
  assert.equal(s.prev, null);
  const week = dashStats(rows, { days: 7, now: NOW, capped: true });
  assert.equal(week.complete, true);
  assert.equal(week.prev, 1);
  assert.equal(dashStats(rows.slice(0, 1), { days: 7, now: NOW, capped: true }).prev, null);
});

test('Эрэмбэ: эхний 6 + «Бусад»; ганц үлдэгдлийг нийлүүлэхгүй', () => {
  const rows = 'АААБББВВГГДЕЖЗ'.split('').map((service) => ({ service }));
  const r = ranked(rows, 'service');
  assert.equal(r.length, 7);
  assert.deepEqual(r.slice(0, 2).map((x) => x.label), ['А', 'Б']);
  assert.deepEqual(r.at(-1), { label: 'Бусад (2)', count: 2, other: true });   // 8 ангилал: Ж, З нийлнэ
  const seven = ranked(rows.slice(0, 13), 'service');   // 7 ангилал — «Бусад» гэж ганцыг нуухгүй
  assert.equal(seven.length, 7);
  assert.ok(!seven.some((x) => x.other));
});

test('Тэнхлэг: цэвэр бүхэл алхам', () => {
  assert.deepEqual(niceScale(0), { max: 4, step: 1 });
  assert.deepEqual(niceScale(3), { max: 3, step: 1 });
  assert.deepEqual(niceScale(8), { max: 8, step: 2 });
  assert.deepEqual(niceScale(23), { max: 30, step: 10 });
  assert.deepEqual(niceScale(130), { max: 150, step: 50 });
});

test('Төлбөр: бүлэг, орсон мөнгө (төлсөн + төлсөн ч цуцлагдсан), захиалсан нийт дүн', () => {
  const L = {
    [U(1)]: { found: true, status: 'confirmed', payStatus: 'paid', amount: 50000 },
    [U(2)]: { found: true, status: 'confirmed', payStatus: 'paid', amount: 349000 },
    [U(3)]: { found: true, status: 'cancelled', payStatus: 'paid', amount: 89000 },
    [U(4)]: { found: true, status: 'cancelled', payStatus: 'expired', amount: 249000 },
    [U(5)]: { found: true, status: 'cancelled', payStatus: 'cancelled', amount: 30000 },
    [U(6)]: { found: true, status: 'pending_payment', payStatus: 'pending', amount: 50000 },
    [U(7)]: { found: true, status: 'confirmed', payStatus: null, amount: null },
    [U(8)]: { found: true, status: 'cancelled', payStatus: 'refunded', amount: 79000 },
  };
  const docs = Object.keys(L).map((id, i) => ({ id: 'o' + i, source: 'ub', ubId: id, createdAt: ts('2026-12-10'), date: '2026-12-15' }));
  docs.push({ id: 'u', source: 'ub', ubId: U(9), createdAt: ts('2026-12-10') }, { id: 'w', status: 'new', createdAt: ts('2026-12-10') });
  const rows = dashRows(docs, (id) => L[id], msOf);
  assert.deepEqual(rows.map(payKind), ['paid', 'paid', 'refund', 'expired', 'expired', 'waiting', 'free', 'refunded', '', '']);
  const s = dashStats(rows, { days: 7, now: NOW });
  assert.deepEqual(s.pay.paid, { n: 2, sum: 399000 });
  assert.deepEqual(s.pay.refund, { n: 1, sum: 89000 });
  assert.deepEqual(s.pay.free, { n: 1, sum: 0 });
  assert.equal(s.received, 488000);
  assert.equal(s.receivedN, 3);
  assert.equal(s.booked, 399000 + 89000 + 249000 + 30000 + 50000 + 79000);
  assert.equal(s.confirmed, 3);
  assert.equal(payKind({ online: true, state: 'cancelled', payStatus: 'refund_required' }), 'refund');
});

test('Төлбөрийн зам хүнээр: дахин оролдоод төлсөн / алдагдсан; ижил цаг; дүн, цагийн бүлэг; нэр, утас буцаахгүй', () => {
  const at = (day, h, m = 0) => ({ toMillis: () => ms(day, h) + m * 60000 });
  const no = { found: true, status: 'cancelled', payStatus: 'cancelled' };
  const ok = { found: true, status: 'confirmed', payStatus: 'paid' };
  const L = {
    [U(1)]: { ...no, phone: '9911-2233', name: 'Нэр А', amount: 88000 },
    [U(2)]: { ...ok, phone: '99112233', name: 'Нэр А', amount: 88000 },    // яг ижил цагаа дахин авч төлсөн
    [U(3)]: { ...no, phone: '88000001', name: 'Нэр Б', amount: 249000 },
    [U(4)]: { ...no, phone: '+976 88000001', name: 'Нэр Б', amount: 349000 },
    [U(5)]: { ...ok, phone: '88000002', amount: 50000 },
    [U(6)]: { ...no, phone: '88000003', amount: 50000 },
    [U(7)]: { ...ok, phone: '88000003', amount: 50000 },   // маргааш нь төлсөн — «алдагдсан» биш
    [U(9)]: { found: true, status: 'cancelled', payStatus: 'refund_required', phone: '88000004', amount: 50000 },
  };
  const row = (n, day, h, time = '10:00', m = 0) => ({ id: `r${n}`, source: 'ub', ubId: U(n), createdAt: at(day, h, m), date: '2026-12-15', time, service: 'IPL' });
  const docs = [row(1, '2026-12-10', 15), row(2, '2026-12-10', 15, '10:00', 19), row(3, '2026-12-10', 23), row(4, '2026-12-10', 23, '11:00', 5),
    row(5, '2026-12-10', 12), row(6, '2026-12-10', 20), row(7, '2026-12-11', 9, '12:00'), row(8, '2026-12-10', 9), row(9, '2026-12-10', 9), { id: 'w', status: 'new', createdAt: at('2026-12-10', 9) }];
  const j = payJourney(docs, (id) => L[id], msOf, { from: '2026-12-10', to: '2026-12-10' });
  assert.deepEqual([j.attempts, j.people, j.unpaid, j.direct, j.recovered, j.lost, j.sameSlot, j.unread, j.cancelled], [7, 5, 4, 2, 2, 1, 1, 1, 1]);
  assert.deepEqual(j.cases.map((c) => [c.id, c.tries, c.amount]), [['r4', 2, 349000]]);
  assert.equal(j.lostSum, 349000);
  assert.deepEqual(j.bands.map((b) => [b.key, b.paid, b.n]), [['low', 1, 2], ['mid', 1, 2], ['high', 0, 2]]);
  assert.deepEqual(j.hours.map((b) => [b.key, b.paid, b.n]), [['day', 2, 3], ['eve', 0, 1], ['night', 0, 2]]);
  assert.ok(!/9911|8800|Нэр/.test(JSON.stringify(j)), 'нэр, утас буцаасан');
});

test('Сараар: хуанлийн сар, дуусаагүй сар өнөөдөр хүртэл, өмнөх сарын мөн үетэй; дууссан сар бүтэн', () => {
  assert.deepEqual([addMonths('2026-01', -1), addMonths('2026-12', 1), monthEnd('2028-02'), monthEnd('2026-12')], ['2025-12', '2027-01', '2028-02-29', '2026-12-31']);
  const at = (d) => ({ toMillis: () => ms(d, 12) });
  const rows = dashRows(['2026-11-05', '2026-11-20', '2026-11-30', '2026-12-01', '2026-12-10', '2026-12-31', '2027-01-02'].map((d, i) => ({ id: String(i), status: 'new', createdAt: at(d) })), () => null, msOf);
  const part = dashStats(rows, { month: '2026-12', now: ms('2026-12-11', 15) });
  assert.deepEqual([part.start, part.end, part.days, part.total, part.prev, part.buckets.length], ['2026-12-01', '2026-12-11', 11, 2, 1, 11]);
  assert.deepEqual([part.per, part.prevPer], ['12-р сард', '11-р сарын эхний 11 хоногт']);
  const full = dashStats(rows, { month: '2026-12', now: ms('2027-01-05', 15) });
  assert.deepEqual([full.end, full.total, full.prev, full.prevPer, full.buckets.length], ['2026-12-31', 3, 3, '11-р сард', 31]);
  assert.equal(dashStats(rows, { month: '2026-12', now: ms('2027-01-05', 15), capped: true }).prev, null);
  // 3-р сарын 31 ↔ 2-р сарын 28: өмнөх сараас хальж 3-р сарыг давхар тоолохгүй
  assert.equal(dashStats(rows, { month: '2027-03', now: ms('2027-03-30', 15) }).prev, 0);
});
