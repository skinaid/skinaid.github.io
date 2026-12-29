// «Онлайн үзлэг» — эмчид очих анхны (нэвтрэх) захидал: бичвэр, холбоос нь (signin-mail.js); админ ХАДГАЛСАН, баталгаажаагүй хаяг руу л
// илгээнэ, «Өөртөө илгээж үзэх» зөвхөн нэвтэрсэн админд очно, хоёулаа туршилтын урилгатай нэг хязгаарт (admin-api.js); хэзээ илгээсэн нь тэр
// хаяг хэвээр байвал л харагдана (store.js, visits-admin.js). Сүлжээгүй. Бүх нэр, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createConsultAdminHandler, MAX_TESTS_PER_HOUR, TESTS_DOC } from '../../api/_lib/consult/admin-api.js';
import { MAIL_LOGO } from '../../api/_lib/consult/mail-logo.js';
import { signinMail } from '../../api/_lib/consult/signin-mail.js';
import { DOCTORS_DOC } from '../../api/_lib/consult/store.js';
import { DOCTOR_PAGE } from '../../api/_lib/consult/tokens.js';
import { deleteWrite, encodeFields } from '../../api/_lib/firestore.js';
import { consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, MIN, SENDER, T0 } from './_consult-env.mjs';

const ADMIN = 'hello@skinaid.mn';
const SUBJECT = 'SkinAid онлайн үзлэг: эмчийн хуудсандаа нэвтэрнэ үү';
const plain = (html) => html.replace(/<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<title>[\s\S]*?<\/title>/g, '').replace(/<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
/** Админы сервер (нэвтэрсэн = ADMIN) */
function server(e, over = {}) {
  const logs = [];
  const handler = createConsultAdminHandler({
    google: e.google, calendar: e.calendar, mailer: e.mailer, fs: e.fs, meet: e.meet, visits: e.admin, now: e.now, log: (m) => logs.push(m), status: () => ({}),
    settings: () => e.store.settings(true), formsReady: () => e.photos.configured(), sweepInfo: () => e.store.sweepInfo(), doctorMailed: (id, email) => e.store.doctorMailed(id, email),
    verifyIdToken: async () => ({ email: ADMIN, uid: 'u' }), ...over,
  });
  const post = async (body) => {
    const r = await handler(new Request('https://www.skinaid.mn/api/consult-admin', { method: 'POST', headers: { Origin: 'https://www.skinaid.mn', 'Content-Type': 'application/json', Authorization: 'Bearer a.b.c' }, body: JSON.stringify(body) }));
    return { status: r.status, json: await r.json() };
  };
  const mailedAt = async () => Object.fromEntries((await post({ action: 'settings-get' })).json.doctors.map((d) => [d.id, d.mailedAt]));
  return { post, logs, mailedAt, send: (doc, email) => post({ action: 'signin-mail', id: doc.id, email }) };
}
const sent = (e) => e.g.mails.map((m) => m.to);
const used = (e) => (e.ffs.read(TESTS_DOC)?.sends ?? []).length;
const letter = (e) => e.g.mailParts(e.g.mails.at(-1).mime);

test('захидал: товч нь эмчийн хуудсыг ШУУД нээнэ (дамжуулах хаяггүй); HTML, энгийн текст ижил; хашилтад нэрлэсэн бичээсүүд хуудсанд яг байгаа; утасны дугааргүй', () => {
  for (const open of [false, true]) {
    const m = signinMail({ link: DOCTOR_PAGE, open });
    assert.equal(m.subject, SUBJECT);
    assert.deepEqual([...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]), [DOCTOR_PAGE, 'https://www.skinaid.mn/']);
    assert.ok(m.text.includes(`Хуудсыг нээх: ${DOCTOR_PAGE}\n`));
    assert.doesNotMatch(m.html + m.text, /google\.com|7600|<script|<img[^>]+src="(?!cid:)/i);
    assert.deepEqual(m.images, [MAIL_LOGO]);
    const html = plain(m.html);
    for (const line of m.text.split('\n').filter(Boolean)) {
      const s = line.replace(/^\d\. /, '').replace(`: ${DOCTOR_PAGE}`, '').replace(/^SkinAid арьсны эмнэлэг · .*$/, 'SkinAid арьсны эмнэлэг');
      assert.ok(html.includes(s), s);
    }
    // Шинэ журам эхэлсэн эсэх, хуудас хоосон эсэхийг худал хэлэхгүй
    assert.equal(/тусад нь мэдэгдэнэ/.test(m.text), !open);
    assert.equal(m.text.includes('«Ирэх онлайн үзлэг алга»'), !open);
  }
  const page = (f) => readFileSync(new URL(`../../admin/${f}`, import.meta.url), 'utf8');
  assert.ok(page('online/index.html').includes('>Google-ээр нэвтрэх<') && signinMail({ link: DOCTOR_PAGE, open: false }).text.includes('«Google-ээр нэвтрэх»'));
  assert.ok(page('online.js').includes("'Ирэх онлайн үзлэг алга.'"));
  for (const link of ['', 'http://www.skinaid.mn/admin/online', 'javascript:alert(1)', undefined]) assert.throws(() => signinMail({ link, open: false }), TypeError);
});

test('signin-mail: хадгалсан, баталгаажаагүй хаяг руу sales-ээс НЭГ захидал; хэзээ илгээсэн нь эмч бүрд; дахин илгээхэд шинэчлэгдэнэ; баталгаажсан хаягууд хэвээр', async () => {
  const e = await consultEnv({ photos: true, seen: [DOC1_MAIL] });
  const s = server(e);
  assert.deepEqual(await s.mailedAt(), { [DOC1.id]: 0, [DOC2.id]: 0 });
  assert.deepEqual((await s.send(DOC2, DOC2_MAIL)), { status: 200, json: { ok: true, at: T0 } });
  assert.deepEqual([sent(e), e.g.mails[0].from, letter(e).subject, e.g.changes.length], [[DOC2_MAIL], SENDER, SUBJECT, 0]);
  const body = () => letter(e)['text/plain'].replace(/\r\n/g, '\n').trim();
  assert.ok(letter(e)['text/html'].includes(`href="${DOCTOR_PAGE}"`));
  assert.equal(body(), signinMail({ link: DOCTOR_PAGE, open: false }).text);
  assert.deepEqual(await s.mailedAt(), { [DOC1.id]: 0, [DOC2.id]: T0 });
  e.clock.t += 3 * MIN;
  assert.equal((await s.send(DOC2, DOC2_MAIL)).status, 200);
  assert.deepEqual([(await s.mailedAt())[DOC2.id], sent(e).length], [T0 + 3 * MIN, 2]);
  assert.deepEqual(e.ffs.read(DOCTORS_DOC), { v: 1, seen: [DOC1_MAIL], mailed: [{ id: DOC2.id, to: DOC2_MAIL, at: T0 + 3 * MIN }] });
  e.setSettings({ mode: 'on' });
  assert.equal((await s.send(DOC2, DOC2_MAIL)).status, 200);
  assert.equal(body(), signinMail({ link: DOCTOR_PAGE, open: true }).text, 'нээлттэй болсны дараах бичвэр');
  // Эмч нэвтэрлээ: баталгаажна, тэмдэг нь үлдэнэ; дахин илгээх шаардлагагүй
  const { status, json } = await e.see(DOC2_MAIL, 'list');
  assert.deepEqual([status, json.error, e.ffs.read(DOCTORS_DOC).seen], [200, undefined, [DOC1_MAIL, DOC2_MAIL]]);
  assert.equal(e.ffs.read(DOCTORS_DOC).mailed.length, 1);
  assert.deepEqual(await s.send(DOC2, DOC2_MAIL), { status: 409, json: { ok: false, error: 'doctor_changed' } });
  assert.equal(sent(e).length, 3);
  assert.doesNotMatch(s.logs.join('\n'), /@/);
});

test('signin-mail: хараахан нэг ч эмч нэвтрээгүй, `consult_settings/doctors` баримт огт үүсээгүй байхад ч: илгээнэ, тэмдэглэнэ, дараа нь эмч нэвтэрч баталгаажна', async () => {
  const e = await consultEnv({ photos: true });
  await e.fs.commit([deleteWrite(DOCTORS_DOC)]);
  assert.equal(e.ffs.read(DOCTORS_DOC), null);
  const s = server(e);
  assert.equal((await s.send(DOC1, DOC1_MAIL)).status, 200);
  assert.deepEqual(e.ffs.read(DOCTORS_DOC), { v: 1, mailed: [{ id: DOC1.id, to: DOC1_MAIL, at: T0 }] });
  assert.deepEqual([await s.mailedAt(), (await e.store.settings(true)).doctors.map((d) => d.ok)], [{ [DOC1.id]: T0, [DOC2.id]: 0 }, [false, false]]);
  e.clock.t += MIN;
  assert.equal((await s.send(DOC2, DOC2_MAIL)).status, 200);
  assert.deepEqual(await s.mailedAt(), { [DOC1.id]: T0, [DOC2.id]: T0 + MIN }, 'нэг эмчийн тэмдэг нөгөөгийнхийг дарахгүй');
  assert.equal((await e.see(DOC1_MAIL, 'list')).status, 200);
  assert.deepEqual((await e.store.settings(true)).doctors.map((d) => d.ok), [true, false]);
  assert.deepEqual([e.ffs.read(DOCTORS_DOC).seen, e.ffs.read(DOCTORS_DOC).mailed.length], [[DOC1_MAIL], 2]);
});

test('signin-mail: хөтчийн өгсөн өөр хаяг, танихгүй эмч, баталгаажсан, хаяггүй эмч рүү илгээхгүй, хязгаар ч зарцуулахгүй', async () => {
  const e = await consultEnv({ seen: [DOC1_MAIL] });
  const s = server(e);
  const bad = [[DOC2, 'oor@example.org'], [DOC2, DOC1_MAIL], [DOC2, ''], [DOC2, undefined], [DOC1, DOC1_MAIL], [{ id: 'x' }, DOC2_MAIL], [{}, undefined]];
  for (const [doc, email] of bad) assert.deepEqual(await s.send(doc, email), { status: 409, json: { ok: false, error: 'doctor_changed' } }, `${doc.id} ${email}`);
  for (const doctors of [[{ ...DOC1, email: DOC1_MAIL }], [{ ...DOC1, email: DOC1_MAIL }, { ...DOC2, email: '' }]]) {
    e.setSettings({ doctors });
    for (const email of [DOC2_MAIL, '']) assert.equal((await s.send(DOC2, email)).status, 409, `${doctors.length} ${email}`);
  }
  assert.deepEqual([sent(e), used(e), e.ffs.read(DOCTORS_DOC).mailed], [[], 0, undefined]);
});

test('хэзээ илгээсэн нь ТЭР хаягийнх: хаяг солигдвол алга, буцаавал (Gmail-ийг цэггүй бичсэн ч) буцаж ирнэ; гэмтсэн бичлэг хуудсыг унагахгүй', async () => {
  const e = await consultEnv({ seen: [] });
  const s = server(e);
  const put = (email) => e.setSettings({ doctors: [{ ...DOC1, email: DOC1_MAIL }, { ...DOC2, email }] });
  put('emch.gmail@gmail.com');
  await s.send(DOC2, 'emch.gmail@gmail.com');
  assert.equal((await s.mailedAt())[DOC2.id], T0);
  put('shine@example.org');
  assert.equal((await s.mailedAt())[DOC2.id], 0);
  put('emchgmail@gmail.com');
  assert.equal((await s.mailedAt())[DOC2.id], T0);
  e.setSettings({ doctors: [{ ...DOC1, email: 'emch.gmail@gmail.com' }, { ...DOC2, email: DOC2_MAIL }] });
  assert.deepEqual(await s.mailedAt(), { [DOC1.id]: 0, [DOC2.id]: 0 }, 'хаяг өөр эмчийнх болсон');
  put('emchgmail@gmail.com');
  for (const mailed of ['x', [null, 7, { id: DOC2.id }, { id: DOC2.id, to: 'emchgmail@gmail.com', at: 'x' }], { a: 1 }]) {
    e.ffs.seed(DOCTORS_DOC, { v: 1, seen: [], mailed }, encodeFields);
    assert.deepEqual(await s.mailedAt(), { [DOC1.id]: 0, [DOC2.id]: 0 }, JSON.stringify(mailed));
  }
});

test('signin-mail: Google холбогдоогүй, татгалзсан бол «илгээсэн» гэж тэмдэглэхгүй; илгээсний ДАРАА тэмдэглэж чадаагүй нь алдаа биш', async () => {
  const off = await consultEnv({ seen: [], connected: false });
  const a = server(off);
  assert.deepEqual([(await a.send(DOC1, DOC1_MAIL)).json.error, used(off)], ['not_connected', 0]);
  const e = await consultEnv({ seen: [] });
  const s = server(e);
  e.g.failNext.push({ match: (u) => u.includes('gmail'), status: 429, body: { error: { code: 429, errors: [{ reason: 'rateLimitExceeded' }] } } });
  assert.deepEqual((await s.send(DOC1, DOC1_MAIL)).json, { ok: false, error: 'google_error', reason: 'rateLimitExceeded', status: 429 });
  assert.deepEqual([(await s.mailedAt())[DOC1.id], sent(e)], [0, []]);
  const lost = server(e, { doctorMailed: async () => { throw Object.assign(new Error(DOC1_MAIL), { name: 'FirestoreError', status: 'UNAVAILABLE' }); } });
  assert.deepEqual([(await lost.send(DOC1, DOC1_MAIL)).json, sent(e)], [{ ok: true, at: T0 }, [DOC1_MAIL]]);
  assert.deepEqual(lost.logs, ['[consult] admin: захидлын тэмдэг бичигдсэнгүй (firestore_UNAVAILABLE)']);
});

test('preview-send: сонгосон загвар ЗӨВХӨН нэвтэрсэн админд — хүсэлтэд өөр хаяг бичсэн ч; «ТУРШИЛТ» / «ЖИШЭЭ» тэмдэгтэй; гараагүй загварыг илгээхгүй', async () => {
  const e = await consultEnv({ photos: true, seen: [] });
  const s = server(e);
  const { mails } = (await s.post({ action: 'preview' })).json;
  assert.deepEqual(mails.map((m) => m.key), ['customer', 'doctor', 'moved', 'cancelled', 'cancelled-doctor', 'passed', 'day', 'soon', 'photos', 'form', 'signin']);
  // Урилга «ТУРШИЛТ», сануулга, мэдэгдэл «ЖИШЭЭ»; нэвтрэх захидал нь жишээ биш (нэр, цаггүй): эмчид очихтой яг ижил
  const mark = { customer: 'ТУРШИЛТ: ', doctor: 'ТУРШИЛТ: ', moved: 'ТУРШИЛТ: ', signin: '' };
  for (const [i, m] of mails.entries()) {
    // Загвар нь цагийн хязгаараас олон: үлдсэнийг нь дараагийн цагт
    if (i === MAX_TESTS_PER_HOUR) e.clock.t += 60 * MIN;
    assert.deepEqual((await s.post({ action: 'preview-send', key: m.key, to: 'oor@example.org', email: 'oor@example.org' })), { status: 200, json: { ok: true, to: ADMIN } }, m.key);
    assert.equal(e.g.mails.length, i + 1);
    assert.equal(letter(e).subject, `${mark[m.key] ?? 'ЖИШЭЭ: '}${m.subject}`);
  }
  assert.ok(sent(e).every((to) => to === ADMIN));
  assert.deepEqual([used(e), e.g.changes.length, e.ffs.read(TESTS_DOC).events], [mails.length - MAX_TESTS_PER_HOUR, 0, []]);
  for (const key of ['nope', '', undefined, 'constructor']) assert.deepEqual((await s.post({ action: 'preview-send', key })).json, { ok: false, error: 'bad_request' });
  e.photos.state.on = false;
  assert.equal((await s.post({ action: 'preview-send', key: 'form' })).status, 400, 'асуумж ажиллахгүй байхад тэр захидал алга');
  assert.equal(e.g.mails.length, mails.length);
});

test('нэг цагийн хязгаар: эмчийн захидал, өөртөө илгээсэн загвар, туршилтын урилга НИЙЛЭЭД; хэтэрвэл юу ч явахгүй, нэг цагийн дараа сэргэнэ', async () => {
  const e = await consultEnv({ seen: [] });
  const s = server(e);
  const ways = [() => s.send(DOC1, DOC1_MAIL), () => s.post({ action: 'preview-send', key: 'signin' }), () => s.post({ action: 'test-invite', emails: ['a@example.org'] })];
  for (let i = 0; i < MAX_TESTS_PER_HOUR; i += 1) assert.equal((await ways[i % ways.length]()).status, 200, String(i));
  const before = e.g.mails.length + e.g.changes.length;
  for (const way of ways) assert.deepEqual(await way(), { status: 429, json: { ok: false, error: 'too_many' } });
  assert.deepEqual([e.g.mails.length + e.g.changes.length, used(e)], [before, MAX_TESTS_PER_HOUR]);
  e.clock.t += 60 * MIN;
  assert.equal((await ways[0]()).status, 200);
  assert.ok(e.clock.t - T0 < DAY);
});
