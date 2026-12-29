// «Онлайн үзлэг» — загвартай урилга (api/_lib/consult/invite-mail.js): хувилбар бүрийн гарчиг, текст; HTML ба энгийн текст ижил мэдээлэлтэй;
// цаг = Улаанбаатарынх; үйлчлүүлэгчийн чагталсан бичвэр; нэрээр HTML, мөр, холбоос тарих боломжгүй; гадны эх сурвалж, скрипт алга; лого
// захидлынхаа дотор. Сүлжээгүй. Бүх нэр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { inviteMail, MAIL_KINDS } from '../../api/_lib/consult/invite-mail.js';
import { MAIL_LOGO } from '../../api/_lib/consult/mail-logo.js';
import { previewHtml } from '../../api/_lib/consult/mail-parts.js';
import { CLINIC_PHONE, NOTICE_REFUND, NOTICE_RESCHEDULE } from '../../api/_lib/consult/texts.js';

const START = Date.parse('2027-01-12T06:00:00Z');   // УБ 14:00, Мягмар
const MIN = 60_000;
const MEET = 'https://meet.google.com/abc-defg-hij';
const V = { to: 'customer', lastName: 'Зохиомол', firstName: 'Сараа', doctorName: 'Б.Зохиомол', startMs: START, endMs: START + 20 * MIN, meet: MEET };
const customer = (over = {}) => inviteMail({ ...V, ...over });
const doctor = (over = {}) => inviteMail({ ...V, to: 'doctor', ...over });
const flat = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim();
/** Захидлыг хөтөч шиг уншина: хүнд харагдах бичвэр (жагсаалтад гарах далд мөргүй), холбоосууд */
function read(m) {
  const d = new JSDOM(m.html).window.document;
  const pre = d.body.querySelector('div[style*="display:none"]');
  const preheader = flat(pre.textContent);
  pre.remove();
  for (const br of d.querySelectorAll('br')) br.replaceWith(' ');
  for (const x of d.querySelectorAll('p,div,h1,h2,td,tr,a')) x.append(' ');
  return { d, preheader, body: flat(d.body.textContent), links: [...d.querySelectorAll('a')].map((a) => a.getAttribute('href')) };
}

test('үйлчлүүлэгчийн урилга: гарчиг, мэндчилгээ, цаг, эмч, Meet-ийн товч ба холбоос, хэрхэн орох, хоёр мэдэгдэл, 103, утас', () => {
  const m = customer();
  assert.equal(m.subject, 'Онлайн үзлэгийн урилга: 1-р сарын 12, 14:00');
  const { d, preheader, body, links } = read(m);
  assert.equal(preheader, 'Мягмар гараг, 14:00–14:20. Эмч Б.Зохиомол. Google Meet видео дуудлага.', 'утасны жагсаалтад гарчгийн доор');
  assert.equal(flat(d.querySelector('h1').textContent), 'Онлайн үзлэгийн урилга');
  for (const text of ['Сайн байна уу, Сараа?', 'Төлбөр тань баталгаажлаа. Таныг онлайн үзлэгт урьж байна.', 'ТОВЛОСОН ЦАГ 14:00 1-р сарын 12 Мягмар гараг 14:00–14:20 (20 минут), Улаанбаатарын цагаар',
    'Эмч Б.Зохиомол', 'Google Meet-ээр нэгдэх', 'Холбоос: meet.google.com/abc-defg-hij', 'Хэрхэн орох вэ?', NOTICE_RESCHEDULE, NOTICE_REFUND, '103 руу залгана уу', 'яаралтай тусламж биш',
    'бусдад бүү дамжуулаарай', 'Гэрэлтэй, нам гүм, бусад хүн саад болохгүй өрөө сонгоорой.']) assert.ok(body.includes(text), text);
  // Холбоос: Meet (товч, бичвэр), утас, сайт — өөр юу ч биш
  assert.deepEqual([...new Set(links)].sort(), ['https://meet.google.com/abc-defg-hij', 'https://www.skinaid.mn/', 'tel:+97676000505']);
  assert.equal(links.filter((x) => x === MEET).length, 2);
  assert.ok(!/асуумж|ТУРШИЛТ|undefined|null|NaN/i.test(m.subject + m.text + m.html), 'асуумж хараахан байхгүй: амлахгүй');
  // Хүнд очих урилга энэ ганц: Google-ээс өөр захидал, календарийн урилга ирнэ гэж хэн хэзээ ч амлахгүй
  for (const to of ['customer', 'doctor']) for (const kind of MAIL_KINDS) { const x = inviteMail({ ...V, to, kind, was: START - 60 * MIN }); assert.ok(!/calendar|календар|тусдаа/i.test(x.text + x.html), `${to} ${kind}`); }
  // Төлбөр нь тодорхойгүй (ресепшн гараар баталгаажуулсан) бол «төлбөр баталгаажлаа» гэхгүй
  assert.ok(!/[Тт]өлбөр тань/.test(customer({ paid: false }).text) && customer({ paid: false }).text.includes('Цаг тань баталгаажлаа.'));
});

test('эмчийн урилга: үйлчлүүлэгчийн нэр, эмчид хамаатай заавар; үйлчлүүлэгчийн төлбөрийн нөхцөл, 103-ын анхааруулга орохгүй', () => {
  const m = doctor();
  assert.equal(m.subject, 'Онлайн үзлэг товлогдлоо: 1-р сарын 12, 14:00');
  const { preheader, body } = read(m);
  assert.equal(preheader, 'Мягмар гараг, 14:00–14:20. Үйлчлүүлэгч: Зохиомол Сараа. Google Meet видео дуудлага.');
  for (const text of ['Сайн байна уу, Б.Зохиомол эмч ээ?', 'Үйлчлүүлэгч төлбөрөө төлж, цагаа баталгаажуулсан.', 'Үйлчлүүлэгч: Зохиомол Сараа', 'Үйлчлүүлэгч орж ирэхгүй бол 7600-0505 руу мэдэгдэнэ үү.']) assert.ok(body.includes(text), text);
  assert.ok(!body.includes(NOTICE_REFUND) && !body.includes(NOTICE_RESCHEDULE) && !body.includes('103'));
  assert.ok(!doctor({ paid: false }).text.includes('төлбөрөө'));
});

test('Meet-д орох заавар бодит байдалтай тохирно: урилга ирсэн хаягаараа нэвтэрнэ; эмч хүсэлт хараад оруулна гэж амлахгүй', () => {
  // Амьд туршилт 2026-12-27: уригдсан зочин бусдын орох хүсэлтийг хардаггүй, оруулж чаддаггүй
  for (const m of [customer(), doctor()]) {
    const { body } = read(m);
    for (const s of [body, m.text]) {
      assert.ok(flat(s).includes('Энэ захидал ирсэн Google хаягаараа нэвтэрч орно уу.'));
      assert.ok(!/хүсэлт илгээ|Зөвшөөрч оруул|мэдэгдэл гарна/.test(flat(s)));
    }
  }
  assert.ok(flat(customer().text).includes('Өөр хаягаар эсвэл нэвтрэлгүй орвол зөвшөөрөл хүлээж магадгүй.'));
  assert.ok(flat(doctor().text).includes('гадна хүлээж байж болно, энэ нь танд харагдахгүй.'));
});

test('өөрчлөлтийн хувилбарууд: юу өөрчлөгдсөнийг гарчиг, эхний өгүүлбэр нь хэлнэ; хуучин цаг дарж зурсан; танихгүй хувилбар = шинэ урилга', () => {
  const was = START - 26 * 60 * MIN;                 // 1/11, Даваа 12:00
  const moved = customer({ kind: 'moved', was });
  assert.equal(moved.subject, 'Цаг өөрчлөгдлөө: 1-р сарын 12, 14:00');
  const r = read(moved);
  assert.ok(r.preheader.startsWith('Шинэ цаг: Мягмар гараг, 14:00–14:20. Өмнөх цаг хүчингүй.'));
  assert.ok(r.body.includes('Таны онлайн үзлэг шинэ цагт шилжлээ. Өмнөх цаг хүчингүй болсон.') && r.body.includes('ШИНЭ ЦАГ 14:00'));
  assert.equal(flat(r.d.querySelector('s').textContent), '1-р сарын 11, Даваа 12:00');
  assert.ok(moved.text.includes('Өмнөх цаг (хүчингүй): 1-р сарын 11, Даваа 12:00\nШинэ цаг: 1-р сарын 12, Мягмар гараг, 14:00–14:20'));
  // Өмнөх цаг нь тодорхойгүй бол таахгүй
  for (const x of [undefined, 0]) { const m = customer({ kind: 'moved', was: x }); assert.ok(!read(m).d.querySelector('s') && !m.text.includes('Өмнөх цаг (хүчингүй)'), String(x)); }
  assert.ok(customer({ kind: 'moved', was, newDoctor: true }).text.includes('Эмч мөн өөрчлөгдсөн.'));
  const forDoctor = doctor({ kind: 'moved', was, newDoctor: true });
  assert.ok(forDoctor.text.includes('Онлайн үзлэг шинэ цагт шилжлээ.') && !/Таны|Эмч мөн/.test(forDoctor.text));

  assert.equal(customer({ kind: 'doctor' }).subject, 'Эмч өөрчлөгдлөө: 1-р сарын 12, 14:00');
  assert.ok(customer({ kind: 'doctor' }).text.includes('Таны онлайн үзлэгийг Б.Зохиомол эмч хийнэ. Цаг хэвээр байна.'));
  assert.ok(customer({ kind: 'doctor', doctorName: '' }).text.includes('Таны онлайн үзлэгийг өөр эмч хийнэ.'));
  assert.equal(customer({ kind: 'updated' }).subject, 'Шинэчилсэн урилга: 1-р сарын 12, 14:00');
  assert.ok(customer({ kind: 'updated' }).text.includes('Өмнөх захидлын оронд энэ урилгыг ашиглана уу.'));
  const again = customer({ kind: 'again' });
  assert.ok(again.subject === customer().subject && again.text.includes('Урилгыг танд дахин илгээж байна.'));
  for (const kind of ['constructor', '__proto__', '', undefined]) assert.equal(customer({ kind }).subject, customer().subject, String(kind));
  // Утасны жагсаалтад ~36 тэмдэгт харагдана: өөрчлөгдсөн цаг нь гарчиг, эхний мөрийн аль алинд нь тасрахгүй (хамгийн урт огноо, гараг)
  const startMs = Date.parse('2026-12-31T14:00:00+08:00');
  const longest = { startMs, endMs: startMs + 20 * MIN };
  for (const to of ['customer', 'doctor']) {
    const x = inviteMail({ ...V, ...longest, to, kind: 'moved', was });
    assert.ok(x.subject.endsWith(': 12-р сарын 31, 14:00') && x.subject.length <= 37, x.subject);
    assert.ok(read(x).preheader.indexOf('14:00–') + 5 <= 32, read(x).preheader);
    for (const kind of MAIL_KINDS) assert.ok(inviteMail({ ...V, ...longest, to, kind, was }).subject.length <= 46, `${to} ${kind}`);
  }
});

test('цаг: Улаанбаатарынх — UTC-ээр өмнөх өдөр ч огноо, гараг зөв; буруу цаг, холбоостой захидал үүсэхгүй', () => {
  const late = Date.parse('2027-01-31T16:30:00Z');   // УБ 2-р сарын 1, Даваа 00:30
  const m = customer({ startMs: late, endMs: late + 20 * MIN });
  assert.equal(m.subject, 'Онлайн үзлэгийн урилга: 2-р сарын 1, 00:30');
  assert.ok(m.text.includes('Товлосон цаг: 2-р сарын 1, Даваа гараг, 00:30–00:50 (20 минут, Улаанбаатарын цагаар)'));
  for (const over of [{ endMs: START }, { startMs: NaN }, { startMs: undefined }]) assert.throws(() => customer(over), TypeError);
  for (const meet of ['http://meet.google.com/a', 'javascript:alert(1)', 'https://x.mn/ a', 'https://x.mn/"onclick="x', "https://x.mn/'", 'https://x.mn/<b>', '', undefined, null]) assert.throws(() => customer({ meet }), TypeError, String(meet));
  assert.throws(() => customer({ form: 'javascript:alert(1)' }), TypeError);
});

test('HTML ба энгийн текст хоёр хувилбарт ижил мэдээлэл: текстийн мөр бүр HTML-д бий', () => {
  const was = START - 24 * 60 * MIN;
  for (const kind of MAIL_KINDS) for (const to of ['customer', 'doctor']) for (const form of ['', 'https://www.skinaid.mn/online-uzleg/asuumj/#a.b']) {
    const m = inviteMail({ ...V, to, kind, was, form, test: kind === 'again' });
    const { body, links } = read(m);
    for (const line of m.text.split('\n').filter(Boolean)) {
      const bare = flat(line.replace(/^(?:\d\.|•) /, ''));
      if (/^https:/.test(bare)) { assert.ok(links.includes(bare), bare); continue; }
      // Цаг: HTML-д том тоо, өдөр, гараг тус тусдаа
      if (/^(?:Товлосон|Шинэ|Өмнөх) цаг/.test(bare)) { for (const bit of bare.split(': ')[1].split(/[,(]/).map((x) => x.replace(')', '').trim())) assert.ok(body.includes(bit), bit); continue; }
      if (bare.includes(' · ')) { for (const bit of bare.split(' · ')) assert.ok(body.includes(bit), bit); continue; }
      assert.ok(body.includes(bare), `${to} ${kind}: ${bare}`);
    }
    // Асуумж: зөвхөн үйлчлүүлэгчид, зөвхөн холбоостой үед
    assert.equal(links.some((x) => x.includes('asuumj')), to === 'customer' && Boolean(form));
    assert.equal(/асуумж/i.test(m.text), Boolean(form));
  }
});

test('үйлчлүүлэгчийн чагталсан бичвэр орно; хоосон бол баталсан анхны утга', () => {
  const notices = { refund: 'Төлбөрийг зөвхөн эмнэлгийн шалтгаанаар буцаана.', reschedule: 'Цагаа 2 өдрийн өмнө 7600-0505 руу залгаж шилжүүлнэ үү.' };
  const m = customer({ notices });
  for (const text of [m.text, read(m).body]) {
    assert.ok(text.includes(notices.refund) && text.includes(notices.reschedule));
    assert.ok(!text.includes(NOTICE_REFUND) && !text.includes(NOTICE_RESCHEDULE));
  }
  for (const n of [undefined, null, {}, { refund: '', reschedule: '  ' }]) assert.equal(customer({ notices: n }).html, customer().html);
});

test('нэр, мэдэгдлээр HTML, холбоос, шинэ мөр тарих боломжгүй; хоосон, хэт урт нэр захидлыг эвдэхгүй; илүү талбар (зовиур г.м.) орохгүй', () => {
  const evil = '<img src=x onerror=alert(1)><a href="https://evil.example">энд дар</a>\r\nBcc: z@q.mn "\'&';
  for (const to of ['customer', 'doctor']) for (const kind of MAIL_KINDS) {
    const clean = read(inviteMail({ ...V, to, kind }));
    const m = inviteMail({ ...V, to, kind, lastName: evil, firstName: evil, doctorName: evil, notices: { refund: evil, reschedule: evil } });
    const { d, links } = read(m);
    assert.deepEqual([d.querySelectorAll('img').length, d.querySelectorAll('script,iframe,link,form,input,[onerror],[onclick]').length], [1, 0], `${to} ${kind}`);
    assert.deepEqual(links, clean.links);
    assert.ok(!/[\r\n]/.test(m.subject));
    assert.ok(!/^Bcc:/m.test(m.text), 'нэр шинэ мөр эхлүүлэхгүй');
    assert.equal(m.text.split('\n').length, inviteMail({ ...V, to, kind }).text.split('\n').length);
  }
  const bare = customer({ firstName: '', lastName: '', doctorName: '' });
  assert.ok(bare.text.includes('Сайн байна уу?') && bare.text.includes('Арьсны эмчийн үзлэг'));
  assert.ok(customer({ firstName: '' }).text.includes('Сайн байна уу, Зохиомол?'));
  const nobody = doctor({ firstName: undefined, lastName: null, doctorName: undefined });
  assert.ok(nobody.text.includes('Сайн байна уу?') && nobody.text.includes('Үйлчлүүлэгчийн онлайн үзлэг') && !/undefined|null/.test(nobody.text + nobody.html));
  assert.ok(customer({ firstName: 'х'.repeat(5_000), doctorName: 'э'.repeat(5_000) }).text.length < 3_000);
  // Өвчин, зовиур, утас: функц ийм талбар авдаггүй — дуудагч андуурч дамжуулсан ч орохгүй
  assert.equal(customer({ complaint: 'ЗОВИУР-ТЭМДЭГ', phone: '99112233', note: 'ОНОШ-ТЭМДЭГ' }).html, customer().html);
});

test('хэлбэр: гадны зураг, фонт, скриптгүй; лого захидлынхаа дотор, унтраавал нэр нь харагдана; Gmail таслах хэмжээнээс бага; туршилтын тэмдэг', () => {
  for (const m of [customer(), doctor(), customer({ kind: 'moved', was: START - 1, form: 'https://www.skinaid.mn/a/', test: true })]) {
    const { d } = read(m);
    assert.ok(!/<script|<link|<iframe|url\(|@import|@font-face|javascript:/i.test(m.html));
    assert.deepEqual([...d.querySelectorAll('img')].map((i) => [i.getAttribute('src'), i.alt, i.width, i.height]), [[`cid:${MAIL_LOGO.cid}`, 'SKIN AID', MAIL_LOGO.width, MAIL_LOGO.height]]);
    assert.ok(Buffer.byteLength(m.html, 'utf8') < 40_000, 'Gmail 102 KB-аас том HTML-ийг таслаж «бүтнээр харах» болгодог');
    assert.equal(d.documentElement.lang, 'mn');
    assert.ok(d.querySelector('body > div[lang="mn"] h1'), 'Gmail <html>-ийг хаядаг: дэлгэц уншигчийн хэл бие дээрээ мөн бий');
    assert.equal(d.querySelectorAll('h1').length, 1);
    for (const t of d.querySelectorAll('table')) assert.equal(t.getAttribute('role'), 'presentation', 'дэлгэц уншигч хүснэгт гэж уншихгүй');
    assert.deepEqual(m.images, [MAIL_LOGO]);
    // Админд хөтчөөр харуулах хувилбар: зөвхөн зургийн хаяг ялгаатай
    assert.equal(previewHtml(m), m.html.replace(`cid:${MAIL_LOGO.cid}`, `data:image/png;base64,${MAIL_LOGO.base64}`));
  }
  const png = Buffer.from(MAIL_LOGO.base64, 'base64');
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
  assert.ok(png.length < 12_000 && png.readUInt32BE(16) >= 2 * MAIL_LOGO.width, 'нягт дэлгэцэнд тод, жижиг файл');
  assert.equal(Math.round(png.readUInt32BE(20) / png.readUInt32BE(16) * MAIL_LOGO.width), MAIL_LOGO.height, 'сунаагүй');

  const t = customer({ test: true });
  assert.ok(t.subject.startsWith('ТУРШИЛТ: Онлайн үзлэгийн урилга'));
  assert.ok(t.text.startsWith('ТУРШИЛТЫН УРИЛГА. Жинхэнэ үзлэг биш') && read(t).body.startsWith('ТУРШИЛТЫН УРИЛГА. Жинхэнэ үзлэг биш'));
  assert.ok(t.text.includes(CLINIC_PHONE));
});

test('эзэмшигчийн сонголт (2026-12-28): суурь нь цагаан, шаргал өнгө алга (лого орно); том дэлгэцэнд өргөн, хэсгүүд зэрэгцэнэ', () => {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const form = 'https://www.skinaid.mn/a/';
  const was = START - 60 * MIN;
  for (const [m, pairs, mark] of [[customer(), 3], [doctor(), 2], [customer({ kind: 'moved', was, form }), 4], [doctor({ kind: 'moved', was, form }), 2], [customer({ test: true }), 3, true]]) {
    // Шаргал = улаан нь цэнхрээсээ их өнгө
    for (const hex of new Set(m.html.match(/#[0-9a-f]{6}\b/gi))) { const [r, , b] = rgb(hex); assert.ok(r <= b, `шаргал өнгө: ${hex}`); }
    const { d } = read(m);
    const rows = [...d.querySelectorAll('td.px')].map((x) => x.getAttribute('bgcolor'));
    assert.equal(rows.filter((x) => x === '#654186').length, 1, 'эмч, товчтой хэсэг л ягаан');
    assert.equal(rows.filter((x) => x === '#ffffff').length, rows.length - (mark ? 2 : 1));
    // Хос хэсэг: зэрэгцэх эхнийхийн дараа нь шууд хоёр дахь нь (утсанд тэр дарааллаар доош цуварна)
    const left = [...d.querySelectorAll('.l')];
    assert.equal(left.length, pairs);
    for (const x of left) assert.equal(x.nextElementSibling.className, 'r');
    assert.equal(d.querySelectorAll('.r').length, pairs);
  }
  const { html } = customer();
  assert.ok(html.includes('max-width:1080px'));
  // calc() мэддэггүй програмд (Yahoo, Outlook.com) хэсгүүд бүтэн өргөнөөрөө доош цуварна
  for (const x of ['l', 'r']) assert.match(html, new RegExp(`\\.${x}\\{float:(left|right) !important;width:100% !important;width:calc\\([^;]+\\) !important;min-width:47% !important;max-width:100% !important\\}`));

  const png = Buffer.from(MAIL_LOGO.base64, 'base64');
  const at = png.indexOf('PLTE');
  const palette = png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4));
  assert.ok(palette.length > 30);
  for (let i = 0; i < palette.length; i += 3) assert.ok(palette[i] <= palette[i + 2], `логоны шаргал өнгө: ${palette.subarray(i, i + 3).toString('hex')}`);
});

test('эзэмшигчийн сонголт (2026-12-28): толгой, хөлд утасны дугаар байхгүй — зөвхөн «Орж чадахгүй бол» ба цаг өөрчлөх, эмчийн зааврын мөрөнд', () => {
  for (const m of [customer(), doctor(), customer({ kind: 'moved', was: START - 60 * MIN }), customer({ test: true })]) {
    const { d } = read(m);
    const rows = [...d.querySelectorAll('td.px')].map((x) => flat(x.textContent));
    const head = rows.find((x) => x.includes(flat(d.querySelector('h1').textContent)));
    const foot = rows.at(-1);
    assert.ok(!head.includes(CLINIC_PHONE), head);
    assert.ok(foot.startsWith('SkinAid арьсны эмнэлэг') && foot.includes('www.skinaid.mn') && !foot.includes(CLINIC_PHONE), foot);
    assert.equal(d.querySelectorAll('a[href^="tel:"]').length, 1);
    assert.equal(m.html.split(CLINIC_PHONE).length - 1, 2);
    assert.equal(m.text.split(CLINIC_PHONE).length - 1, 2);
    assert.ok(m.text.includes(`Орж чадахгүй бол: ${CLINIC_PHONE}`));
    assert.ok(m.text.split('\n').includes('SkinAid арьсны эмнэлэг · www.skinaid.mn'));
  }
});
