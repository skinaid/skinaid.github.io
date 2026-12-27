// «Онлайн үзлэг» — хөтөч, серверийн НЭГ дүрэм (assets/js/consult-rules.js): үйлчилгээний id, нэр, утас, и-мэйл, хэдэн цагийн өмнө
// захиалах, и-мэйлийн түгээмэл алдааны сануулга. Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanEmail, cleanName, cleanPhone, CONSULT_SERVICE_ID, emailHint, enoughNotice, isConsultService, maskEmail, NAME_MAX,
} from '../../assets/js/consult-rules.js';
import { UB_LINKS } from '../../assets/js/ub-catalog.js';

test('үйлчилгээ: сайтын каталогийн «Онлайн үзлэг» (exam-2)-тэй ижил id', () => {
  assert.equal(CONSULT_SERVICE_ID, UB_LINKS['exam-2'][0], 'каталогийн холбоос өөрчлөгдвөл дүрмийг мөн шинэчилнэ');
  assert.equal(isConsultService(CONSULT_SERVICE_ID), true);
  assert.equal(isConsultService(CONSULT_SERVICE_ID.toUpperCase()), true);
  for (const v of [UB_LINKS['exam-1']?.[0], '', null, undefined, 5, [CONSULT_SERVICE_ID], {}]) assert.equal(isConsultService(v), false, String(v));
});

test('cleanName: кирилл, латин, давхар нэр, «Б.Болд»; тоо, холбоос, HTML, мөр таслалт, ганц үсгийг хүлээж авахгүй', () => {
  for (const [v, want] of [
    ['Болд', 'Болд'], ['  Бат-Эрдэнэ ', 'Бат-Эрдэнэ'], ['Б.Болд', 'Б.Болд'], ['Мөнх  Эрдэнэ', 'Мөнх Эрдэнэ'], ["O'Brien", "O'Brien"], ['Үүрцайх', 'Үүрцайх'], ['Bold', 'Bold'], ['Ёндон', 'Ёндон'],
    ['И\u0306'.concat('н'), 'Йн'],   // задарсан «й» (NFD) → нэг тэмдэгт
    ['Бат\nЭрдэнэ', 'Бат Эрдэнэ'],   // мөр таслалт = зай
  ]) assert.equal(cleanName(v), want, v);
  for (const v of ['', ' ', 'Б', 'Б.', '-', 'Болд1', '99112233', 'www.example.com', 'example.com', 'Бат<b>', 'Болд@x', 'a/b', '.Болд', "'Болд", 'Болд😀', 'https://x.mn', null, undefined, 7, {}, ['Болд'], 'а'.repeat(NAME_MAX + 1)]) {
    assert.equal(cleanName(v), '', String(v));
  }
  assert.equal(cleanName('а'.repeat(NAME_MAX)).length, NAME_MAX);
  // Урилгад нэр дундуур нь холбоос, шинэ мөр оруулах боломжгүй
  for (const v of ['Болд http://evil.example', 'Болд\u2028Эмч: Хуурамч 5', 'Болд evil.example']) assert.equal(cleanName(v), '', v);
});

test('cleanPhone: UB Beauty-ийн дүрэмтэй ижил — 8 орон, 5–9-өөр эхэлсэн; 976 угтварыг хасна', () => {
  for (const [v, want] of [['99112233', '99112233'], ['9911 2233', '99112233'], ['+976 9911-2233', '99112233'], ['97699112233', '99112233'], [99112233, '99112233'], ['76000505', '76000505'], ['50112233', '50112233']]) assert.equal(cleanPhone(v), want, String(v));
  for (const v of ['', '9911223', '991122334', '12345678', '49112233', null, undefined, '97612345678', {}]) assert.equal(cleanPhone(v), '', String(v));
});

test('cleanEmail, maskEmail: зөв хэлбэрийг жижиг үсгээр; далдалсан хэлбэрт зөвхөн эхний үсэг, домэйн', () => {
  assert.equal(cleanEmail('  Bat.Bold@Gmail.COM '), 'bat.bold@gmail.com');
  for (const v of ['', 'bat', 'bat@', '@gmail.com', 'bat@gmail', 'bat bold@gmail.com', 'bat@gmail..com', 'b..t@gmail.com', 'bat@gmail.com, x@y.mn', 'бат@gmail.com', '"b"@x.mn', 'a@b.c', null, 5]) assert.equal(cleanEmail(v), '', String(v));
  assert.equal(maskEmail('bat.bold@gmail.com'), 'b•••@gmail.com');
  assert.equal(maskEmail('буруу'), '');
});

test('emailHint: түгээмэл алдаанд санал болгоно; зөв болон мэдэхгүй домэйнд дуугүй', () => {
  for (const [v, want] of [
    ['bat@gmail.con', 'bat@gmail.com'], ['bat@gmial.com', 'bat@gmail.com'], ['bat@gmal.com', 'bat@gmail.com'], ['bat@gmail.co', 'bat@gmail.com'], ['bat@gmail', 'bat@gmail.com'],
    ['bat@gmaill.com', 'bat@gmail.com'], ['bat@yaho.com', 'bat@yahoo.com'], ['bat@yahoo.con', 'bat@yahoo.com'], ['bat@hotmial.com', 'bat@hotmail.com'], ['bat@outlok.com', 'bat@outlook.com'],
    ['bat@iclould.com', 'bat@icloud.com'], ['BAT@GMAIL.CON', 'bat@gmail.com'], ['bat@gmai.con', 'bat@gmail.com'],
  ]) assert.equal(emailHint(v), want, v);
  for (const v of ['bat@gmail.com', 'bat@yahoo.com', 'bat@skinaid.mn', 'bat@ymail.com', 'bat@mail.com', 'bat@email.com', 'bat@example.org', 'bat@num.edu.mn', '', '@', 'bat', null, 'bat@']) assert.equal(emailHint(v), '', String(v));
});

test('enoughNotice: эхлэхээс доод тал нь N цагийн өмнө (яг N цаг = зөвшөөрнө)', () => {
  const now = Date.parse('2027-01-12T03:00:00Z');
  assert.equal(enoughNotice('2027-01-12T06:00:00Z', now, 3), true);
  assert.equal(enoughNotice('2027-01-12T05:59:59Z', now, 3), false);
  assert.equal(enoughNotice('2027-01-12T14:00:00+08:00', now, 3), true, 'цагийн бүстэй хэлбэр');
  assert.equal(enoughNotice('2027-01-12T03:00:00Z', now, 0), true);
  assert.equal(enoughNotice('2027-01-12T02:59:59Z', now, 0), false, 'өнгөрсөн цаг');
  for (const v of ['', 'маргааш', undefined, null]) assert.equal(enoughNotice(v, now, 3), false, String(v));
});
