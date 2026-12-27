// «Онлайн үзлэг» — үйлчлүүлэгч, эмчид очих бичвэр (api/_lib/consult/texts.js): эзэмшигчийн 2026-12-26-нд баталсан хоёр
// мэдэгдэл үг үсгээр, утас = сайтын утас, цаг = Улаанбаатарын цагаар, урилга / захидалд өвчний мэдээлэл, HTML тарилт байхгүй.
// Сүлжээгүй. Бүх нэр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { site } from '../../content/site.mjs';
import {
  CLINIC_PHONE, CONSULT_MINUTES, CONSULT_SENDER_EMAIL, CONSULT_SENDER_NAME, CONSULT_TZ, formMail, inviteDescription, inviteTitle, NOTICE_REFUND, NOTICE_RESCHEDULE,
  oneLine, visitMail, whenLabels,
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

test('урилга: гарчиг; тайлбарт нэр, эмч, цаг, Meet-ийн заавар, хоёр мэдэгдэл, 103, утас — өвчний мэдээлэлгүй', () => {
  assert.equal(inviteTitle(), 'SkinAid — Онлайн үзлэг');
  assert.equal(inviteTitle({ test: true }), 'ТУРШИЛТ — SkinAid — Онлайн үзлэг');
  const d = inviteDescription({ customerName: 'Зохиомол Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END });
  const lines = d.split('\n');
  assert.equal(lines[0], 'SkinAid арьсны эмнэлгийн онлайн үзлэг');
  assert.ok(lines.includes('Үйлчлүүлэгч: Зохиомол Болд'));
  assert.ok(lines.includes('Эмч: Зохиомол эмч'));
  assert.ok(lines.includes('Хугацаа: 2027-01-12, Мягмар 14:00–14:20 (Улаанбаатарын цагаар)'));
  assert.ok(lines.includes(`• ${NOTICE_RESCHEDULE}`) && lines.includes(`• ${NOTICE_REFUND}`), 'хоёр мэдэгдэл хоёулаа урилгад');
  assert.ok(d.includes('103 руу залгана уу') && d.includes('яаралтай тусламж биш'));
  assert.ok(d.includes('Google Meet') && d.includes('7600-0505') && d.includes('www.skinaid.mn'));
  assert.ok(!d.includes('ТУРШИЛТ'));
  assert.ok(!/<[a-z/]/i.test(d), 'энгийн текст (HTML биш)');
  // Өвчин, зовиурын мэдээлэл: функц ийм талбар хүлээж авдаггүй — дуудагч андуурч дамжуулсан ч урилгад орохгүй (зочдын шуудан,
  // календарьт үүрд үлдэх текст)
  const withHealth = inviteDescription({ customerName: 'Зохиомол Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END, complaint: 'ЗОВИУР-ТЭМДЭГ', answers: { allergy: 'ХАРШИЛ-ТЭМДЭГ' }, note: 'ЭМ-ТЭМДЭГ', diagnosis: 'ОНОШ-ТЭМДЭГ' });
  assert.equal(withHealth, d);
  assert.ok(!/ТЭМДЭГ/.test(withHealth));
  // Туршилтын урилга: эхний мөрөнд тод анхааруулга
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

test('«Асуумж бөглөх» захидал: гарчиг, текст, HTML; нэр / эмчийн нэр дэх HTML-ийг саармагжуулна; холбоос зөвхөн https', () => {
  const m = formMail({ firstName: 'Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END, link: 'https://www.skinaid.mn/online-uzleg/asuumj/' });
  assert.equal(m.subject, 'SkinAid: Онлайн үзлэгийн асуумжаа бөглөнө үү (01/12 14:00)');
  assert.ok(m.text.startsWith('Сайн байна уу, Болд?\n'));
  assert.ok(m.text.includes('Үзлэг: 2027-01-12, Мягмар 14:00–14:20, эмч Зохиомол эмч.'));
  assert.ok(m.text.includes('\nhttps://www.skinaid.mn/online-uzleg/asuumj/\n'));
  assert.ok(m.text.includes('Асуух зүйл байвал 7600-0505.'));
  assert.ok(m.html.includes('<a href="https://www.skinaid.mn/online-uzleg/asuumj/"') && m.html.includes('>Асуумж бөглөх</a>'));
  assert.ok(m.html.startsWith('<!DOCTYPE html><html lang="mn">') && m.html.endsWith('</div></body></html>'));
  assert.ok(!m.subject.includes('ТУРШИЛТ') && !m.text.includes('ТУРШИЛТ') && !m.html.includes('ТУРШИЛТ'));
  assert.ok(!/<script|<img|<link|<iframe|url\(|@import/i.test(m.html), 'захидалд гадны эх сурвалж, скрипт алга');

  // Туршилт
  const t = formMail({ firstName: 'Болд', doctorName: 'Эмч', startMs: START, endMs: END, link: 'https://www.skinaid.mn/', test: true });
  assert.ok(t.subject.startsWith('ТУРШИЛТ: SkinAid: '));
  assert.ok(t.text.startsWith('ЭНЭ БОЛ ТУРШИЛТЫН ЗАХИДАЛ') && t.html.includes('ЭНЭ БОЛ ТУРШИЛТЫН ЗАХИДАЛ'));

  // Нэр хоосон → «Сайн байна уу?»; нэр дэх HTML, мөр таслалт
  assert.ok(formMail({ firstName: '', doctorName: 'Эмч', startMs: START, endMs: END, link: 'https://www.skinaid.mn/' }).text.startsWith('Сайн байна уу?\n'));
  const x = formMail({ firstName: '<img src=x onerror=alert(1)>\r\nBcc: z@q.mn', doctorName: '"><script>alert(2)</script>', startMs: START, endMs: END, link: 'https://www.skinaid.mn/?a=1&b=2' });
  assert.ok(!/<img|<script/i.test(x.html), 'HTML тарилт саармагжсан');
  assert.ok(x.html.includes('&lt;img src=x onerror=alert(1)&gt; Bcc: z@q.mn') && x.html.includes('&quot;&gt;&lt;script&gt;'));
  assert.ok(x.html.includes('href="https://www.skinaid.mn/?a=1&amp;b=2"'));
  assert.ok(!x.subject.includes('\n') && !x.subject.includes('\r'));

  // Холбоос: https биш, зайтай, HTML тэмдэгттэй → алдаа
  for (const link of ['http://www.skinaid.mn/', 'javascript:alert(1)', 'https://x.mn/ a', 'https://x.mn/"onclick="x', "https://x.mn/'", 'https://x.mn/<b>', '', undefined]) {
    assert.throws(() => formMail({ firstName: 'А', doctorName: 'Б', startMs: START, endMs: END, link }), TypeError, String(link));
  }
});

test('урилгын тайлбар: үйлчлүүлэгчийн ЧАГТАЛСАН бичвэр орно (админ сүүлд нь өөрчилсөн ч); асуумжийн мөр зөвхөн асуумж үнэхээр илгээгддэг болсон үед', () => {
  const base = { customerName: 'Зохиомол Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END };
  const plain = inviteDescription(base);
  assert.ok(!/асуумж/i.test(plain) && !plain.includes('ҮЗЛЭГИЙН ӨМНӨ'), 'илгээгээгүй захидлыг амлахгүй');
  const form = inviteDescription({ ...base, form: true });
  assert.ok(form.includes('\nҮЗЛЭГИЙН ӨМНӨ\nТанд тусад нь «Асуумж бөглөх» захидал илгээсэн.'));
  assert.ok(form.indexOf('ХЭРХЭН ОРОХ ВЭ') < form.indexOf('ҮЗЛЭГИЙН ӨМНӨ') && form.indexOf('ҮЗЛЭГИЙН ӨМНӨ') < form.indexOf('ЦАГ ӨӨРЧЛӨХ, ТӨЛБӨР'));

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

test('«Үзлэгийн холбоос» захидал (админ «Дахин илгээх»): цаг, эмч, Meet холбоос; өвчний мэдээлэлгүй; HTML тарилт, буруу холбоос орохгүй', () => {
  const v = { firstName: 'Болд', doctorName: 'Зохиомол эмч', startMs: START, endMs: END, link: 'https://meet.google.com/abc-defg-hij' };
  const m = visitMail(v);
  assert.equal(m.subject, 'SkinAid: Онлайн үзлэгийн холбоос (01/12 14:00)');
  assert.ok(m.text.startsWith('Сайн байна уу, Болд?\n'));
  assert.ok(m.text.includes('Үзлэг: 2027-01-12, Мягмар 14:00–14:20 (Улаанбаатарын цагаар), эмч Зохиомол эмч.'));
  assert.ok(m.text.includes('\nhttps://meet.google.com/abc-defg-hij\n') && m.text.includes('7600-0505'));
  assert.ok(m.html.includes('<a href="https://meet.google.com/abc-defg-hij"') && m.html.includes('>Үзлэгт орох</a>'));
  assert.ok(!/асуумж|ТУРШИЛТ/i.test(m.subject + m.text + m.html), 'асуумжийн захидалтай андуурагдахгүй');
  assert.ok(visitMail({ ...v, doctorName: '' }).text.includes('Үзлэг: 2027-01-12, Мягмар 14:00–14:20 (Улаанбаатарын цагаар).'), 'эмчийн нэр хоосон');
  const x = visitMail({ ...v, firstName: '<img src=x onerror=alert(1)>\r\nBcc: z@q.mn', doctorName: '"><script>alert(2)</script>' });
  assert.ok(!/<img|<script/i.test(x.html) && !/[\r\n]/.test(x.subject));
  for (const link of ['http://meet.google.com/abc', 'javascript:alert(1)', 'https://x.mn/"onclick="x', '', undefined]) assert.throws(() => visitMail({ ...v, link }), TypeError, String(link));
});
