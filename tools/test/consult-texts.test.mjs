// «Онлайн үзлэг» — Google Calendar-ийн урилгын бичвэр, мэдэгдлүүд (api/_lib/consult/texts.js): эзэмшигчийн 2026-12-26-нд баталсан
// хоёр мэдэгдэл үг үсгээр, утас = сайтын утас, цаг = Улаанбаатарын цагаар, урилгад өвчний мэдээлэл, HTML тарилт байхгүй. Загвартай
// урилга = consult-invite-mail.test.mjs. Сүлжээгүй. Бүх нэр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { site } from '../../content/site.mjs';
import {
  CLINIC_PHONE, CONSULT_MINUTES, CONSULT_SENDER_EMAIL, CONSULT_SENDER_NAME, CONSULT_TZ, inviteDescription, inviteTitle, NOTICE_REFUND, NOTICE_RESCHEDULE,
  oneLine, whenLabels,
} from '../../api/_lib/consult/texts.js';

const START = Date.parse('2027-01-12T06:00:00Z');   // УБ 14:00, Мягмар
const END = START + 20 * 60_000;

test('тогтмолууд: илгээх хаяг, утас = сайтын утас (content/site.mjs), хугацаа, цагийн бүс', () => {
  assert.equal(CONSULT_SENDER_EMAIL, 'sales.skinaid@gmail.com', 'эзэмшигчийн шаардлага: урилга үргэлж энэ хаягаас');
  assert.equal(CLINIC_PHONE, site.phone.display, 'texts.js-ийн утас сайтынхтай ижил байх ёстой');
  assert.equal(CONSULT_MINUTES, 20);
  assert.equal(CONSULT_TZ, 'Asia/Ulaanbaatar');
  assert.ok(CONSULT_SENDER_NAME.includes('SkinAid'));
});

test('QPay алхмын хоёр мэдэгдэл — эзэмшигчийн баталсан үг үсгээр (өөрчлөх бол эзэмшигчээс асууна)', () => {
  assert.equal(NOTICE_REFUND, 'Төлсөн төлбөрийг буцаан олгохгүй. Эмнэлгийн шалтгаанаар үзлэг хийгдээгүй тохиолдолд цагийг шилжүүлэх буюу төлбөрийг буцаана.');
  assert.equal(NOTICE_RESCHEDULE, 'Өдөр, цагаа шилжүүлэх бол үзлэгээс 1-ээс доошгүй өдрийн өмнө 7600-0505 дугаарт холбогдож мэдэгдэнэ үү.');
});

test('whenLabels: Улаанбаатарын цагаар (серверийн цагийн бүсээс үл хамааран); шөнө дунд давахад огноо зөв; буруу цагийг хүлээж авахгүй', () => {
  assert.deepEqual(whenLabels(START, END), { date: '2027-01-12', weekday: 'Мягмар', from: '14:00', to: '14:20', long: '2027-01-12, Мягмар 14:00–14:20', short: '01/12 14:00' });
  // UTC 2027-01-12 16:30 = УБ 2027-01-13 00:30 (Лхагва) — огноо, гараг УБ-ынхаар
  const late = Date.parse('2027-01-12T16:30:00Z');
  const l = whenLabels(late, late + 20 * 60_000);
  assert.equal(l.long, '2027-01-13, Лхагва 00:30–00:50');
  assert.equal(l.short, '01/13 00:30');
  // Долоон гараг бүгд
  const days = [...Array(7)].map((_, i) => whenLabels(Date.parse('2027-01-10T04:00:00Z') + i * 86_400_000, Date.parse('2027-01-10T04:20:00Z') + i * 86_400_000).weekday);
  assert.deepEqual(days, ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба']);
  for (const [a, b] of [[START, START], [END, START], [NaN, END], [START, Infinity], ['x', END]]) assert.throws(() => whenLabels(a, b), TypeError);
});

test('oneLine: мөр таслах, удирдах тэмдэгтийг зай болгоно (толгой / тайлбарт мөр нэмж чадахгүй), уртыг хязгаарлана', () => {
  assert.equal(oneLine('  Бат\r\nBcc: x@y.mn\tЭрдэнэ \u2028 '), 'Бат Bcc: x@y.mn Эрдэнэ');
  assert.equal(oneLine('a\u0000b\u007fc'), 'a b c');
  assert.equal(oneLine(null), '');
  assert.equal(oneLine(undefined), '');
  assert.equal(oneLine('x'.repeat(300)).length, 120);
  assert.equal(oneLine('x'.repeat(300), 10).length, 10);
});

test('календарийн тэмдэглэл: гарчиг; тайлбарт нэр, эмч, цаг, хэрхэн орох, хоёр мэдэгдэл, 103, утас, урилга хаанаас очсон — өвчний мэдээлэлгүй', () => {
  assert.equal(inviteTitle(), 'SkinAid — Онлайн үзлэг');
  assert.equal(inviteTitle({ test: true }), 'ТУРШИЛТ — SkinAid — Онлайн үзлэг');
  const d = inviteDescription({ customerName: 'Зохиомол Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END });
  const lines = d.split('\n');
  assert.equal(lines[0], 'SkinAid арьсны эмнэлгийн онлайн үзлэг');
  assert.ok(lines.includes('Үйлчлүүлэгч: Зохиомол Болд'));
  assert.ok(lines.includes('Эмч: Зохиомол эмч'));
  assert.ok(lines.includes('Хугацаа: 2027-01-12, Мягмар 14:00–14:20 (Улаанбаатарын цагаар)'));
  assert.ok(lines.includes(`• ${NOTICE_RESCHEDULE}`) && lines.includes(`• ${NOTICE_REFUND}`), 'хоёр мэдэгдэл хоёулаа');
  assert.ok(d.includes('103 руу залгана уу') && d.includes('яаралтай тусламж биш'));
  assert.ok(d.includes('Google Meet') && d.includes('7600-0505') && d.includes('www.skinaid.mn'));
  // Энэ бичвэр захидлаар очихгүй: өөрийгөө «урилга» гэхгүй, жинхэнэ урилга хаанаас очсоныг хэлнэ
  assert.ok(d.includes(`Дэлгэрэнгүй заавар нь ${CONSULT_SENDER_EMAIL} хаягаас очсон урилгын захидалд бий.`));
  assert.ok(!/энэ урилг|асуумж/i.test(d));
  // Google энэ бичвэрийг өөрийн хэлбэрээр, утсан дээр бүтнээр нь харуулдаг тул БОГИНО байна
  assert.ok(lines.length <= 16 && d.length < 900, `${lines.length} мөр, ${d.length} тэмдэгт`);
  assert.ok(!d.includes('ТУРШИЛТ'));
  assert.ok(!/<[a-z/]/i.test(d), 'энгийн текст (HTML биш)');
  // Өвчин, зовиурын мэдээлэл: функц ийм талбар хүлээж авдаггүй — дуудагч андуурч дамжуулсан ч орохгүй (зочдын календарьт үүрд
  // үлдэх текст)
  const withHealth = inviteDescription({ customerName: 'Зохиомол Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END, complaint: 'ЗОВИУР-ТЭМДЭГ', answers: { allergy: 'ХАРШИЛ-ТЭМДЭГ' }, note: 'ЭМ-ТЭМДЭГ', diagnosis: 'ОНОШ-ТЭМДЭГ' });
  assert.equal(withHealth, d);
  assert.ok(!/ТЭМДЭГ/.test(withHealth));
  // Туршилт: эхний мөрөнд тод анхааруулга
  const t = inviteDescription({ customerName: 'А', doctorName: 'Б', startMs: START, endMs: END, test: true });
  assert.match(t.split('\n')[0], /^ЭНЭ БОЛ ТУРШИЛТЫН УРИЛГА — жинхэнэ үзлэг биш\./);
  // Нэрэнд мөр таслах тэмдэгт орсон ч тайлбарт шинэ мөр, хуурамч хэсэг нэмж чадахгүй
  const evil = inviteDescription({ customerName: 'Болд\nЭмч: Хуурамч\n\nТӨЛБӨР БУЦААНА', doctorName: 'Жинхэнэ', startMs: START, endMs: END });
  assert.equal(evil.split('\n').filter((l) => l.startsWith('Эмч: ')).length, 1);
  assert.equal(evil.split('\n').length, lines.length, 'мөрийн тоо өөрчлөгдөхгүй');
  // Google тайлбарыг HTML гэж уншдаг: нэрээр шошго (холбоос, зураг) тарих боломжгүй — `<`, `>` хасагдана
  const tag = inviteDescription({ customerName: 'Болд <a href="https://evil.example">энд дар</a>', doctorName: '<img src=x onerror=alert(1)>Эмч', startMs: START, endMs: END });
  assert.ok(!/[<>]/.test(tag));
  assert.ok(tag.split('\n').includes('Үйлчлүүлэгч: Болд a href="https://evil.example" энд дар /a'));
  assert.ok(tag.split('\n').includes('Эмч: img src=x onerror=alert(1) Эмч'));
  assert.equal(tag.split('\n').length, lines.length);
  // UB Beauty эмчийн нэрийг нуусан (хоосон) бол «Эмч: » гэсэн хоосон мөр гарахгүй
  const noName = inviteDescription({ customerName: 'Зохиомол Болд', doctorName: '', startMs: START, endMs: END });
  assert.equal(noName, lines.filter((l) => !l.startsWith('Эмч: ')).join('\n'));
});

test('календарийн тайлбар: үйлчлүүлэгчийн ЧАГТАЛСАН бичвэр орно (админ сүүлд нь өөрчилсөн ч)', () => {
  const base = { customerName: 'Зохиомол Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END };
  const plain = inviteDescription(base);
  const notices = { refund: 'Төлбөрийг зөвхөн эмнэлгийн шалтгаанаар буцаана.', reschedule: 'Цагаа шилжүүлэх бол 2 өдрийн өмнө 7600-0505 руу залгана уу.' };
  const own = inviteDescription({ ...base, notices }).split('\n');
  assert.ok(own.includes(`• ${notices.refund}`) && own.includes(`• ${notices.reschedule}`));
  assert.ok(!own.includes(`• ${NOTICE_REFUND}`) && !own.includes(`• ${NOTICE_RESCHEDULE}`));
  assert.equal(own.length, plain.split('\n').length);
  // Хоосон / буруу утга → баталсан анхны бичвэр; шошго, мөр таслалт тайлбарт шинэ мөр, холбоос үүсгэхгүй
  for (const n of [undefined, null, {}, { refund: '', reschedule: '  ' }]) assert.equal(inviteDescription({ ...base, notices: n }), plain);
  const evil = inviteDescription({ ...base, notices: { refund: 'А <a href="https://evil.example">энд</a>\nЭмч: Хуурамч', reschedule: notices.reschedule } });
  assert.ok(!/[<>]/.test(evil));
  assert.equal(evil.split('\n').filter((l) => l.startsWith('Эмч: ')).length, 1);
});
