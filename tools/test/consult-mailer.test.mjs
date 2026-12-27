// «Онлайн үзлэг» — илгээх хаягаас захидал илгээх (api/_lib/consult/mailer.js): хаягийн хатуу шалгалт, толгойд мөр таслах
// тэмдэгтээр өөр хүлээн авагч / толгой нэмэх боломжгүй (header injection), кирилл гарчиг, нэрийн кодчилол, мөрийн урт,
// бичвэр дотор харагдах зураг, Gmail API руу нэг хүсэлт (token зөвхөн Authorization толгойд). Google = хуурамч. Сүлжээгүй. Бүх хаяг
// ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleError } from '../../api/_lib/consult/google-http.js';
import { MAIL_LOGO } from '../../api/_lib/consult/mail-logo.js';
import { buildMime, cleanEmail, createMailer, encodeHeader, GMAIL_SEND_URL, mailDate } from '../../api/_lib/consult/mailer.js';
import { createFakeGoogle } from './_fake-google.mjs';

const SENDER = 'sales.skinaid@gmail.com';
const NAME = 'SkinAid арьсны эмнэлэг';
const BOTH = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/gmail.send'];
const SENT_AT = Date.parse('2026-12-05T02:10:09Z');
const decodeWords = (s) => s.replace(/\r\n(?=[ \t])/g, '').replace(/(\?=)\s+(?==\?)/g, '$1').replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
const headersOf = (mime) => mime.slice(0, mime.indexOf('\r\n\r\n')).replace(/\r\n(?=[ \t])/g, '').split('\r\n');
const kindOf = async (p) => { try { await p; } catch (e) { return e instanceof GoogleError ? `${e.kind}${e.status ? `:${e.status}` : ''}${e.reason ? `:${e.reason}` : ''}` : `other:${e.name}`; } return 'ok'; };

function env({ scopes = BOTH } = {}) {
  const g = createFakeGoogle();
  let n = 0;
  const getAccessToken = async () => { const token = `ya29.mail-${++n}`; g.access.set(token, { email: SENDER, scopes, exp: Date.now() + 3_600_000 }); return token; };
  return { g, mailer: createMailer({ getAccessToken, fetchImpl: g.fetchImpl, fromName: NAME, fromEmail: SENDER, now: () => SENT_AT }) };
}

test('cleanEmail: энгийн хаягийг жижиг үсгээр; зай, мөр таслалт, хашилт, таслал, хоёр хаяг, нэртэй хэлбэр, IP, урт хаягийг хүлээж авахгүй', () => {
  for (const [input, want] of [
    [' Test.User+x@Gmail.com ', 'test.user+x@gmail.com'], ['a@b.mn', 'a@b.mn'], ['ner_ovog-1@mail.example.co.uk', 'ner_ovog-1@mail.example.co.uk'], ['a@xn--80aa.xn--l1acc', 'a@xn--80aa.xn--l1acc'],
  ]) assert.equal(cleanEmail(input), want);
  for (const bad of [
    '', ' ', 'a', 'a@', '@b.mn', 'a@b', 'a@b.', 'a@.mn', 'a b@c.mn', 'a@b c.mn', 'a@b.mn\r\nBcc: x@y.mn', 'a@b.mn\nx', 'a@b.mn,c@d.mn', 'a@b.mn;c@d.mn', 'a@b.mn c@d.mn',
    'Нэр <a@b.mn>', '<a@b.mn>', '"a b"@c.mn', 'a@[127.0.0.1]', 'a@127.0.0.1', 'a..b@c.mn', '.a@c.mn', 'a.@c.mn', 'a@c..mn', 'a@-c.mn', 'a@c-.mn', 'нэр@gmail.com', 'a@жишээ.мон',
    'a@b.m', 'a@b.123', `${'a'.repeat(65)}@b.mn`, `a@${'b'.repeat(250)}.mn`, 'a@b.mn\u0000', 'a@b.mn%0d%0aBcc:x@y.mn', 'mailto:a@b.mn', null, undefined, 5, {}, ['a@b.mn'],
  ]) assert.equal(cleanEmail(bad), '', JSON.stringify(bad));
});

test('encodeHeader: ASCII хэвээр; кирилл → RFC 2047 үгс (тэмдэгтийг дундуур нь таслахгүй, мөр бүр ≤ 75), буцааж уншихад ижил; мөр таслалт арилна', () => {
  assert.equal(encodeHeader('Plain subject 123'), 'Plain subject 123');
  const subject = 'ТУРШИЛТ: SkinAid: Онлайн үзлэгийн асуумжаа бөглөнө үү (01/12 14:00)';
  const enc = encodeHeader(subject);
  const words = enc.split('\r\n ');
  assert.ok(words.length > 1);
  for (const w of words) {
    assert.match(w, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    assert.ok(w.length <= 75, `encoded-word ${w.length} тэмдэгт`);
    assert.ok(`Subject: ${w}`.length <= 76);
    // Үг бүр дангаараа зөв UTF-8 (тэмдэгтийн дундуур таслаагүй)
    assert.ok(!Buffer.from(w.slice(10, -2), 'base64').toString('utf8').includes('\ufffd'));
  }
  assert.equal(decodeWords(enc), subject);
  // Гарчигт мөр таслалт оруулж толгой нэмэх оролдлого — нэг мөр болно
  const evil = encodeHeader('Сайн уу\r\nBcc: evil@example.com\r\n\r\n<html>');
  assert.ok(!/\r\n(?! )/.test(evil), 'эвхэлтээс өөр мөр таслалт алга');
  assert.equal(decodeWords(evil), 'Сайн уу Bcc: evil@example.com <html>');
  assert.equal(encodeHeader('Subject\r\nBcc: evil@example.com'), 'Subject Bcc: evil@example.com');
  assert.ok(decodeWords(encodeHeader('я'.repeat(600))).length <= 400, 'уртыг хязгаарлана');
  // ASCII боловч encoded-word хэлбэртэй текст: хэвээр нь дамжуулбал хүлээн авагчийн програм тайлж бичсэнээс ӨӨР текст харуулна
  // (гарчиг / нэрийг хуурах) → кодчилно; тайлахад бичсэн тэмдэгтүүд яг хэвээрээ гарна
  for (const spoof of ['=?UTF-8?B?0KHQutC40L0=?=', 'Re: =?utf-8?Q?hello?= world', 'a =? b']) {
    const enc = encodeHeader(spoof);
    assert.ok(!enc.includes(spoof), spoof);
    assert.match(enc, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    assert.equal(Buffer.from(enc.slice(10, -2), 'base64').toString('utf8'), spoof);
    const from = headersOf(buildMime({ fromName: spoof, fromEmail: SENDER, to: 'a@b.mn', subject: spoof, text: 't', html: 'h' }));
    assert.equal(from[1], `From: ${enc} <${SENDER}>`);
    assert.equal(from[3], `Subject: ${enc}`);
  }
  // Хашилт / налуу зураасаар «нуусан» encoded-word: хашилтыг хассаны ДАРАА шалгана (эс бөгөөс `"=?UTF-8?Q?…?="` болж гарна)
  for (const hidden of ['="?UTF-8?Q?hi?=', '=\\?UTF-8?Q?hi?=', '"="?"UTF-8?Q?hi?="']) {
    const from = headersOf(buildMime({ fromName: hidden, fromEmail: SENDER, to: 'a@b.mn', subject: 's', text: 't', html: 'h' }))[1];
    assert.equal(from, `From: ${encodeHeader('=?UTF-8?Q?hi?=')} <${SENDER}>`, hidden);
    assert.ok(!from.includes('Q?hi'));
  }
});

test('mailDate: RFC 5322 огноо (UTC, «+0000»); буруу утгад алдаа', () => {
  assert.equal(mailDate(SENT_AT), 'Sat, 05 Dec 2026 02:10:09 +0000');
  assert.equal(mailDate(0), 'Thu, 01 Jan 1970 00:00:00 +0000');
  assert.match(mailDate(Date.now()), /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} \+0000$/);
  for (const bad of [NaN, Infinity, -Infinity, undefined, null, '2026-12-05', 8.64e15 + 1, {}]) assert.throws(() => mailDate(bad), TypeError, String(bad));
});

test('buildMime: толгой (нэг Date, нэг From, нэг To, нэг Subject), multipart/alternative, бие base64 (76 багана), CRLF; мөр бүр ≤ 76', () => {
  const mime = buildMime({ fromName: NAME, fromEmail: SENDER, to: 'Zochin@Example.com', subject: 'SkinAid: Онлайн үзлэгийн асуумжаа бөглөнө үү (01/12 14:00)', text: `Сайн байна уу?\n${'Урт мөр. '.repeat(40)}`, html: '<p>Сайн байна уу?</p>', boundary: 'skinaid_test', dateMs: SENT_AT });
  assert.ok(!/(^|[^\r])\n/.test(mime), 'бүх мөр таслалт CRLF');
  for (const line of mime.split('\r\n')) assert.ok(line.length <= 76, `${line.length}: ${line.slice(0, 40)}`);
  const h = headersOf(mime);
  assert.deepEqual(h.map((l) => l.slice(0, l.indexOf(':'))), ['Date', 'From', 'To', 'Subject', 'MIME-Version', 'Content-Type']);
  assert.equal(h[0], 'Date: Sat, 05 Dec 2026 02:10:09 +0000');
  assert.equal(decodeWords(h[1]), `From: ${NAME} <${SENDER}>`);
  assert.equal(h[2], 'To: <zochin@example.com>');
  assert.equal(decodeWords(h[3]), 'Subject: SkinAid: Онлайн үзлэгийн асуумжаа бөглөнө үү (01/12 14:00)');
  assert.equal(h[5], 'Content-Type: multipart/alternative; boundary="skinaid_test"');
  // Жинхэнэ (санамсаргүй, 32 тэмдэгт) заагтай үед ч мөр бүр ≤ 76: Content-Type мөр эвхэгдэнэ; огноо өгөөгүй бол одоогийн цаг
  const real = buildMime({ fromName: NAME, fromEmail: SENDER, to: 'a@b.mn', subject: 'SkinAid: Онлайн үзлэгийн асуумжаа бөглөнө үү (01/12 14:00)', text: 't', html: 'h' });
  for (const line of real.split('\r\n')) assert.ok(line.length <= 76, `${line.length}: ${line.slice(0, 40)}`);
  assert.match(real, /\r\nContent-Type: multipart\/alternative;\r\n boundary="skinaid_[0-9a-f]{24}"\r\n\r\n--skinaid_/);
  assert.ok(Math.abs(Date.parse(headersOf(real)[0].slice(6)) - Date.now()) < 5000);
  const parts = mime.split('--skinaid_test');
  assert.equal(parts.length, 4);
  assert.equal(parts[3], '--\r\n');
  const body = (p) => Buffer.from(p.slice(p.indexOf('\r\n\r\n') + 4).replace(/\r\n/g, ''), 'base64').toString('utf8');
  assert.match(parts[1], /^\r\nContent-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n/);
  assert.match(parts[2], /^\r\nContent-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n/);
  assert.equal(body(parts[1]), `Сайн байна уу?\n${'Урт мөр. '.repeat(40)}`);
  assert.equal(body(parts[2]), '<p>Сайн байна уу?</p>');
  // Санамсаргүй зааг: захидал бүрт өөр, биед тохиолдохгүй хэлбэр
  const auto = /boundary="(skinaid_[0-9a-f]{24})"/.exec(buildMime({ fromName: NAME, fromEmail: SENDER, to: 'a@b.mn', subject: 's', text: 't', html: 'h' }))[1];
  assert.notEqual(auto, /boundary="([^"]+)"/.exec(buildMime({ fromName: NAME, fromEmail: SENDER, to: 'a@b.mn', subject: 's', text: 't', html: 'h' }))[1]);
  // ASCII нэр: хашилтад, хашилт / урвуу зураасыг хасна
  assert.equal(headersOf(buildMime({ fromName: 'Skin "Aid", Clinic\\', fromEmail: SENDER, to: 'a@b.mn', subject: 's', text: 't', html: 'h' }))[1], `From: "Skin Aid, Clinic" <${SENDER}>`);
});

test('buildMime: толгойд тарилт хийх боломжгүй — хүлээн авагч, илгээгч буруу бол алдаа; гарчиг, нэр дэх мөр таслалт толгой нэмэхгүй', () => {
  const base = { fromName: NAME, fromEmail: SENDER, to: 'a@b.mn', subject: 's', text: 't', html: 'h' };
  for (const to of ['a@b.mn\r\nBcc: evil@example.com', 'a@b.mn, evil@example.com', 'Нэр <a@b.mn>', '', null]) assert.throws(() => buildMime({ ...base, to }), TypeError, String(to));
  for (const fromEmail of ['', 'evil@example.com\r\nX: y', null]) assert.throws(() => buildMime({ ...base, fromEmail }), TypeError);
  for (const [k, v] of [['text', ''], ['html', ''], ['text', null], ['html', undefined]]) assert.throws(() => buildMime({ ...base, [k]: v }), TypeError);
  const mime = buildMime({ ...base, subject: 'Сайн уу\r\nBcc: evil@example.com\r\nTo: <evil2@example.com>', fromName: 'SkinAid\r\nBcc: evil3@example.com' });
  const names = headersOf(mime).map((l) => l.slice(0, l.indexOf(':')));
  assert.deepEqual(names, ['Date', 'From', 'To', 'Subject', 'MIME-Version', 'Content-Type'], 'нэмэлт толгой (Bcc, хоёр дахь To) үүсээгүй');
  assert.ok(!/^Bcc:/mi.test(mime) && (mime.match(/^To:/gm) || []).length === 1);
});

test('buildMime: зурагтай захидал = multipart/related [ alternative [ text, html ], зураг ]; зургийг бичвэр нь Content-ID-аар дуудна; буруу зураг бол алдаа', () => {
  const base = { fromName: NAME, fromEmail: SENDER, to: 'a@b.mn', subject: 's', text: 'Текст', html: `<img src="cid:${MAIL_LOGO.cid}">`, dateMs: SENT_AT };
  /** Нэг түвшний задлагч: толгой + хэсгүүд (заагийг RFC 2046-ийн дагуу мөрийн ЭХНЭЭС тулгана) */
  const parse = (raw) => {
    const cut = raw.indexOf('\r\n\r\n');
    const head = raw.slice(0, cut).replace(/\r\n(?=[ \t])/g, '');
    const body = raw.slice(cut + 4);
    const type = /^Content-Type: ([^;\r]+)/mi.exec(head)[1];
    const b = (/boundary="([^"]+)"/.exec(head) || [])[1];
    if (!b) return { type, head, data: Buffer.from(body.replace(/\r\n/g, ''), 'base64') };
    const chunks = `\r\n${body}`.split(`\r\n--${b}`);
    assert.match(chunks.at(-1), /^--\r\n/, 'хаалтын зааг');
    return { type, head, boundary: b, parts: chunks.slice(1, -1).map((x) => parse(x.replace(/^\r\n/, ''))) };
  };
  for (const boundary of [undefined, 'x']) {
    const mime = buildMime({ ...base, images: [MAIL_LOGO], boundary });
    for (const line of mime.split('\r\n')) assert.ok(line.length <= 76, `${line.length}: ${line.slice(0, 40)}`);
    const m = parse(mime);
    assert.deepEqual([m.type, m.parts.map((x) => x.type)], ['multipart/related', ['multipart/alternative', 'image/png']]);
    assert.match(m.head, /type="multipart\/alternative"/);
    const [alt, img] = m.parts;
    assert.deepEqual(alt.parts.map((x) => [x.type, x.data.toString('utf8')]), [['text/plain', base.text], ['text/html', base.html]]);
    assert.ok(!alt.boundary.startsWith(m.boundary) && !m.boundary.startsWith(alt.boundary), 'дотно зааг гадныхтай андуурагдахгүй');
    assert.match(img.head, new RegExp(`Content-ID: <${MAIL_LOGO.cid.replace('.', '\\.')}>`));
    assert.match(img.head, /Content-Disposition: inline; filename="skinaid\.png"/);
    assert.equal(img.data.toString('base64'), MAIL_LOGO.base64);
  }
  assert.equal(parse(buildMime({ ...base, images: [] })).type, 'multipart/alternative');
  for (const bad of [{ type: 'image/svg+xml' }, { type: 'image/png\r\nX: y' }, { cid: 'a>\r\nX: y' }, { cid: '' }, { name: 'a"b.png' }, { base64: 'a b' }, { base64: '' }]) {
    assert.throws(() => buildMime({ ...base, images: [{ ...MAIL_LOGO, ...bad }] }), TypeError, JSON.stringify(bad));
  }
});

test('send: Gmail API руу нэг POST (raw = base64url MIME), token зөвхөн Authorization толгойд; From = илгээх хаяг (дуудагч сольж чадахгүй)', async () => {
  const e = env();
  const r = await e.mailer.send({ to: 'Zochin@Example.com', subject: 'Гарчиг', text: 'Текст', html: '<p>HTML</p>', fromEmail: 'evil@example.com', fromName: 'Хуурамч' });
  assert.match(r.id, /^msg-\d+$/);
  assert.equal(e.g.calls.length, 1);
  const c = e.g.calls[0];
  assert.equal(c.url, GMAIL_SEND_URL);
  assert.equal(GMAIL_SEND_URL, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal(c.method, 'POST');
  assert.equal(c.headers.Authorization, 'Bearer ya29.mail-1');
  const sent = JSON.parse(c.body);
  assert.deepEqual(Object.keys(sent), ['raw']);
  assert.match(sent.raw, /^[A-Za-z0-9_-]+$/, 'base64url (+, /, = байхгүй)');
  assert.equal(e.g.mails.length, 1);
  assert.equal(e.g.mails[0].to, 'zochin@example.com');
  const p = e.g.mailParts(e.g.mails[0].mime);
  assert.equal(headersOf(e.g.mails[0].mime)[0], `Date: ${mailDate(SENT_AT)}`, 'илгээх үеийн цаг (тарьсан цагаар)');
  assert.equal(p.from, `${NAME} <${SENDER}>`);
  assert.equal(p.subject, 'Гарчиг');
  assert.equal(p['text/plain'], 'Текст');
  assert.equal(p['text/html'], '<p>HTML</p>');
  assert.ok(!e.g.mails[0].mime.includes('evil@example.com') && !p.from.includes('Хуурамч'));
});

test('send: буруу хаягт Google рүү юу ч явахгүй; Google-ийн алдаа → GoogleError (код); хуучирсан token-д нэг удаа давтана (давхар захидалгүй)', async () => {
  const e = env();
  for (const to of ['', 'a@b', 'a@b.mn\r\nBcc: x@y.mn', 'a@b.mn,c@d.mn', undefined]) await assert.rejects(e.mailer.send({ to, subject: 's', text: 't', html: 'h' }), TypeError, String(to));
  assert.equal(e.g.calls.length, 0);
  assert.equal(await kindOf(env({ scopes: ['https://www.googleapis.com/auth/calendar.events'] }).mailer.send({ to: 'a@b.mn', subject: 's', text: 't', html: 'h' })), 'http:403:insufficientPermissions');
  const bad = env();
  bad.g.failNext.push({ match: (u) => u === GMAIL_SEND_URL, status: 200, body: {} });
  assert.equal(await kindOf(bad.mailer.send({ to: 'a@b.mn', subject: 's', text: 't', html: 'h' })), 'bad_response');
  const down = env();
  down.g.failNext.push({ match: () => true, throw: new TypeError('fetch failed') });
  assert.equal(await kindOf(down.mailer.send({ to: 'a@b.mn', subject: 's', text: 't', html: 'h' })), 'network');
  const stale = env();
  stale.g.failNext.push({ match: (u) => u === GMAIL_SEND_URL, status: 401, body: { error: { errors: [{ reason: 'authError' }] } } });
  assert.match((await stale.mailer.send({ to: 'a@b.mn', subject: 's', text: 't', html: 'h' })).id, /^msg-/);
  assert.equal(stale.g.mails.length, 1);
  assert.deepEqual(stale.g.calls.map((c) => c.headers.Authorization), ['Bearer ya29.mail-1', 'Bearer ya29.mail-2']);
});
