// «Онлайн үзлэг» — ХЭН ЮУ МЭДЭЖ БАЙНА ВЭ: нэг үзлэгийн САНАМСАРГҮЙ түүх. Ресепшн цаг, эмчийг солих, цуцлах, сэргээх, өнгөрсөн цаг руу зөөх; админ
// хаяг засах, эмчийн хаягийг хасах / баталгаажаагүйгээр солих, дахин илгээх; Google хэвийн, алдаа өгдөг, тасарсан; цаг урагшилж үзлэг нь өнгөрөх.
// Google өөрөө хэнд ч бичдэггүй тул эцэст нь ҮНЭХЭЭР очсон захидлуудыг UB Beauty-тэй тулгана:
//   1. Хүн бүрийн хамгийн сүүлчийн захидал бодит байдалтай таарна, ЭСВЭЛ ажилтанд улаан тэмдэг байна — мэдээгүй хүн чимээгүй үлдэхгүй.
//   2. Эсрэгээр: бүгд тодорхой мэдсэн бол захидлын улаан тэмдэг байхгүй.
//   3. Захидал бүр явах мөчдөө үнэн, одоогийн хаягт л; логт нэр, хаяг алга.
// Мэдэгдэж байгаа ганц хязгаар (README «Мэдэж үлдээсэн»): очсон эсэх нь тодорхойгүй захидалд бичсэн цаг өнгөрвөл өмнөхийг нь хэлэхээ больдог.
// Дүрмийг flow.js-ээс ҮЛ ХАМААРАН энд дахин бичсэн. Зэрэг ажил, функц унтрах = consult-chaos.test.mjs.
// Дараалал тогтмол (seed): унасан дугаарыг `TOLD_FIRST=<seed> TOLD_RUNS=1`, удаан туршилтыг `TOLD_RUNS=2000` гэж ажиллуулна.
// Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flagsOf, readConsult } from '../../api/_lib/consult/flow.js';
import { GoogleError } from '../../api/_lib/consult/google-http.js';
import { bid, consultEnv, DAY, DOC1, DOC2, HOUR, MIN, random, SENDER, T0 } from './_consult-env.mjs';

const FIRST = Number(process.env.TOLD_FIRST) || 1;
const RUNS = Number(process.env.TOLD_RUNS) || 40;
const ID = bid(1);
const VISIT = 20 * MIN;
const ADMIN = { email: 'hello@skinaid.mn' };
const DOCTORS = [DOC1, DOC2];                       // хоёроос олон бол «нэг л өмнөх эмчийг санана» гэсэн мэдэгдэж байгаа хязгаар саад болно
const mimeOf = (init) => Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8');
/** Гарчгийн төгсгөл дэх цаг (Улаанбаатар, UTC+8) */
const label = (ms) => { const d = new Date(ms + 8 * HOUR); return `${d.getUTCMonth() + 1}-р сарын ${d.getUTCDate()}, ${d.toISOString().slice(11, 16)}`; };
const kindOf = (title) => (/цуцлагдлаа$/.test(title) ? 'cancelled' : /өөр эмчид шилжлээ$/.test(title) ? 'passed' : /^(?:Онлайн үзлэг (?:маргааш|өнөөдөр)|Асуумж)/.test(title) ? 'note' : 'invite');
const NOT_TOLD = ['invite_failed', 'update_failed', 'letter_failed', 'letter_unsure', 'no_meet'];

/** @returns {Promise<{ problems: string[], log: string[], letters: number, seen: Set<string> }>} seen = явцад нь гарч байсан тэмдгүүд */
async function world(seed) {
  const R = random(seed);
  const int = (n) => Math.floor(R() * n);
  const pick = (list) => list[int(list.length)];
  const problems = new Set();
  const log = [];
  const note = (m) => log.push(`${label(e.clock.t)}  ${m}`);
  let e = null;
  let google = 'ok';                                // ok | lossy | off
  let readAt = 0;                                   // UB Beauty-ийн сүүлчийн өөрчлөлтийг систем АНХ уншсан; 0 = хараахан
  const times = new Map();                          // гарчигт гарах цаг → мс
  const mail = Object.fromEntries(DOCTORS.map((d, i) => [d.id, { name: `emch${i + 1}`, n: 0, email: '', ok: true }]));
  const letters = [];                               // очсон нь: { to, who, kind, when, link, at, sure }
  const doubts = [];                                // очоогүй, гэхдээ «очсон байж болох» хариутай: мөн ийм

  function read(mime) {
    const { subject, 'text/plain': text } = e.g.mailParts(mime);
    const [, to] = /^To: <([^>]+)>/m.exec(mime);
    const [, title, when] = /^(.+): (\d+-р сарын \d+, \d\d:\d\d)$/.exec(subject);
    const who = DOCTORS.find((d) => to.startsWith(mail[d.id].name))?.id ?? 'customer';
    return { to, who, title, kind: kindOf(title), when, link: (/https:\/\/meet\.google\.com\/\S+/.exec(text) ?? [''])[0], at: e.clock.t };
  }
  /** Gmail хүлээж авсан захидал. sure = бидэнд ч «явсан» гэж хариулсан */
  function delivered(mime, sure) {
    const m = read(mime);
    const { who, title, kind, when } = m;
    const c = readConsult(ID, e.doc(ID));
    const on = c.state === 'booked' && c.endMs > e.clock.t;
    if (kind === 'cancelled' && on) problems.add('үзлэг хэвээр байхад «цуцлагдлаа»');
    if (kind === 'passed' && c.doctorId === who) problems.add('үзлэгтэй эмчид «өөр эмчид шилжлээ»');
    if (kind === 'invite' && !(on && label(c.startMs) === when && (who === 'customer' || who === c.doctorId))) problems.add('бодит байдалтай таарахгүй урилга');
    if (m.to !== (who === 'customer' ? c.email : mail[who].ok && mail[who].email)) problems.add('одоогийн хаяг биш рүү захидал');
    letters.push({ ...m, sure });
    note(`→ ${m.to}: ${title}, ${when}${sure ? '' : ' (хариу нь ирээгүй)'}`);
  }
  const lost = () => new DOMException('t', 'TimeoutError');
  const wrap = {
    google: (f) => async (url, init) => {
      const isMail = String(url).includes('gmail');
      const how = google === 'lossy' && (isMail || init.method !== 'GET') && !String(url).includes('oauth2') ? pick(['', '', '', '', 'lost', 'refused', 'ran', '503', 'ran503']) : '';
      if (isMail && ['lost', '503'].includes(how)) doubts.push(read(mimeOf(init)));
      if (how === 'lost') throw lost();                                                       // явсангүй
      if (how === 'refused' || how === '503') return new Response('{}', { status: how === '503' ? 503 : 429 });
      const n = e ? e.g.mails.length : 0;
      const res = await f(url, init);
      if (e && e.g.mails.length > n) delivered(e.g.mails.at(-1).mime, !how);
      if (how === 'ran') throw lost();                                                        // явсан, хариу нь алдагдсан
      return how ? new Response('{}', { status: 503 }) : res;
    },
  };

  e = await consultEnv({ wrap });
  e.hooks.beforeUb = (url) => { if (url.includes(ID)) readAt ||= e.clock.t; };
  const saveDoctors = () => {
    e.setSettings({ doctors: DOCTORS.map((d) => ({ ...d, email: mail[d.id].email })) });
    e.setSeen(DOCTORS.map((d) => mail[d.id]).filter((m) => m.ok && m.email).map((m) => m.email));
  };
  const newMail = (d, ok) => { const m = mail[d.id]; Object.assign(m, { email: `${m.name}.${m.n += 1}@example.org`, ok }); };
  for (const d of DOCTORS) newMail(d, true);
  saveDoctors();
  const reception = (patch, what) => {
    e.fub.set(ID, { ...patch, ...(patch.startMs ? { endMs: patch.startMs + VISIT } : {}) });
    readAt = 0;
    times.set(label(e.fub.rows.get(ID).startMs), e.fub.rows.get(ID).startMs);
    note(`UB: ${what} ${label(e.fub.rows.get(ID).startMs)}`);
  };
  await e.register(ID, {}, { startMs: T0 + (3 + int(60)) * HOUR });
  reception({ status: 'confirmed', pay: 'paid' }, 'төлсөн');
  await e.pass(5 * MIN);

  let guests = 0;
  const events = {
    move: () => reception({ startMs: e.clock.t + (1 + int(72)) * HOUR }, 'зөөсөн'),
    shift: () => reception({ startMs: e.fub.rows.get(ID).startMs + pick([-24, -3, -1, 1, 3, 24]) * HOUR }, 'зөөсөн'),
    past: () => reception({ startMs: e.clock.t - (1 + int(30)) * HOUR }, 'өнгөрсөн цаг руу'),
    doctor: () => reception({ doctor: DOCTORS.find((d) => d.id !== e.fub.rows.get(ID).doctor.id) }, 'эмчийг сольсон'),
    cancel: () => reception({ status: 'cancelled' }, 'цуцалсан'),
    restore: () => reception({ status: 'confirmed' }, 'сэргээсэн'),
    address: () => {
      const d = pick(DOCTORS);
      const how = pick(['хассан', 'шинэ', 'баталгаажаагүй', 'баталгаажсан']);
      const m = mail[d.id];
      if (how === 'хассан') m.email = '';
      else if (how !== 'баталгаажсан' || !m.email) newMail(d, how !== 'баталгаажаагүй');
      else m.ok = true;
      saveDoctors();
      note(`${d.name}: хаяг ${how}`);
    },
    email: async () => { await e.runner.fixEmail(ID, `zochin${guests += 1}@example.com`, { admin: true }); note('үйлчлүүлэгчийн хаягийг зассан'); },
    google: async () => {
      const was = google;
      const next = pick(['ok', 'lossy', 'off']);
      if (next === 'off' && was !== 'off') e.g.revokeAll(SENDER);
      google = 'ok';
      if (next !== 'off' && was === 'off') await e.connect();
      google = next;
      note(`Google: ${next}`);
    },
    check: () => e.admin.handle({ action: 'visit-check', id: ID }, ADMIN, e.clock.t),
    resend: async () => {
      const was = readAt;
      const { visit } = (await e.admin.handle({ action: 'visit', id: ID }, ADMIN, e.clock.t)).body;
      readAt = was;                                 // дэлгэрэнгүй нь UB Beauty-ээс зөвхөн утсыг уншдаг
      // Google-ийн алдааг admin-api.js дэлгэцийн үг болгодог
      const said = await e.admin.handle({ action: 'visit-resend', id: ID, to: visit.resendTo }, ADMIN, e.clock.t)
        .then((r) => r.body.how ?? r.body.error, (err) => { if (err instanceof GoogleError) return err.message; throw err; });
      note(`дахин илгээсэн: ${visit.resendTo} → ${said}`);
    },
  };
  const often = ['move', 'doctor', 'doctor', 'address', 'google', 'google', ...Object.keys(events)];
  const seen = new Set();
  const flagsNow = async () => { const list = flagsOf(readConsult(ID, e.doc(ID)), await e.store.settings(true), e.clock.t); for (const f of list) seen.add(f); return list; };
  for (let left = 4 + int(9); left > 0; left -= 1) {
    await events[pick(often)]();
    const wait = pick([0, 5 * MIN, 5 * MIN, 20 * MIN, 40 * MIN, 3 * HOUR, 12 * HOUR, 30 * HOUR]);
    if (wait) await e.pass(wait, wait > HOUR ? 15 * MIN : 5 * MIN);
    await flagsNow();
  }
  if (google === 'off') { google = 'ok'; await e.connect(); }
  google = 'ok';
  note('саатал арилсан');
  await e.pass(5 * HOUR, 15 * MIN);
  // Аль эрт өнгөрсөн, «хийсэн» үзлэгийг ховор уншдаг (`schedule`): ажилтан «Одоо шалгах» дарна
  if (!readAt) { await events.check(); await e.pass(HOUR, 15 * MIN); }

  /* ---------- Дүгнэлт ---------- */
  const now = e.clock.t;
  const ub = e.fub.rows.get(ID);
  const c = readConsult(ID, e.doc(ID));
  const flags = await flagsNow();
  const red = (...list) => list.some((f) => flags.includes(f));
  const on = ub.status === 'confirmed' && ub.endMs > now;
  const last = (who, before = Infinity) => letters.filter((m) => m.who === who && m.kind !== 'note' && m.at < before && (who !== 'customer' || m.to === c.email)).at(-1);
  const current = (m) => Boolean(m) && m.kind === 'invite' && m.when === label(ub.startMs) && m.link === c.inv.meet;
  /** Урилгатайгаа, цаг нь хараахан болоогүй: тэр цагт орж ирнэ */
  const waiting = (m, at = now) => Boolean(m) && m.kind === 'invite' && times.get(m.when) + VISIT > at;
  const inDoubt = (who, m) => doubts.filter((d) => d.who === who && d.kind !== 'note' && d.at > (m?.at ?? 0)).at(-1);
  let calm = true;                                  // бүгд ТОДОРХОЙ мэдсэн
  for (const who of ['customer', ...DOCTORS.map((d) => d.id)]) {
    const m = last(who);
    const name = who === 'customer' ? 'үйлчлүүлэгч' : who === ub.doctor.id ? 'эмч' : 'өмнөх эмч';
    const usable = who === 'customer' || (mail[who].ok && mail[who].email);
    const doubt = inDoubt(who, m);
    if (doubt) calm = false;
    if (on && name !== 'өмнөх эмч') {
      const good = current(m) && (who === 'customer' || !usable || m.to === mail[who].email);
      if (!good && !red(...NOT_TOLD, ...(who === 'customer' ? [] : ['doctor_email']))) problems.add(`үзлэгтэй ${name}: сүүлчийн захидал нь таарахгүй, тэмдэггүй`);
      if (!good || !m.sure || !usable) calm = false;
    } else {
      if (waiting(m) && !red('cancel_failed') && !(doubt && times.get(doubt.when) + VISIT <= now)) problems.add(`үзлэггүй болсон ${name}: урилгатайгаа үлдсэн, тэмдэггүй`);
      if (m && (waiting(m) || !m.sure)) calm = false;
    }
  }
  if (calm && red(...NOT_TOLD, 'cancel_failed')) problems.add(`бүгд мэдсэн ч тэмдэгтэй (${flags})`);
  if (red('invite_failed', 'update_failed', 'letter_failed', 'no_meet')) problems.add(`саатал арилсан ч гацсан (${flags})`);
  // Төлсөн үзлэгийн цаг өнгөрсөн: үйлчлүүлэгч нь тэр цагийг мэдэж байсан уу
  if (ub.status === 'confirmed' && ub.endMs <= now) {
    const knew = last('customer', ub.endMs);
    const right = Boolean(knew) && knew.kind === 'invite' && knew.when === label(ub.startMs);
    if (readAt < ub.endMs && !right && !red('never_invited')) problems.add('төлсөн, цагаа мэдээгүй, цаг нь өнгөрсөн: тэмдэггүй');
    if (right && knew.sure && red('never_invited')) problems.add('цагаа мэдэж байсан атлаа «мэдээгүй» гэсэн тэмдэг');
    if (readAt >= ub.endMs && waiting(last('customer', readAt), readAt) && !red('never_invited')) problems.add('хүлээж байсан цагийг нь өнгөрсөн рүү зөөсөн: тэмдэггүй');
  }
  if (e.logs.some((l) => /@|Болд|Зохиомол|meet\.google|0000-4000/.test(l))) problems.add('логт хувийн мэдээлэл');
  note(`тэмдэг: ${flags}`);
  return { problems: [...problems], log, letters: letters.length, seen };
}

test(`санамсаргүй түүх × ${RUNS}: хүн бүрийн сүүлчийн захидал бодит байдалтай таарна, эсвэл ажилтанд улаан тэмдэг байна; бүгд мэдсэн бол тэмдэггүй`, async () => {
  const bad = [];
  let letters = 0;
  const seen = new Set();
  for (let seed = FIRST; seed < FIRST + RUNS; seed += 1) {
    const r = await world(seed);
    if (r.problems.length) bad.push({ seed, problems: r.problems });
    if (r.problems.length && RUNS === 1) console.log(r.log.join('\n'));
    letters += r.letters;
    for (const f of r.seen) seen.add(f);
  }
  assert.deepEqual(bad, []);
  const must = ['update_failed', 'cancel_failed', 'letter_unsure', 'never_invited', 'doctor_email', 'paid_cancelled'];
  if (RUNS >= 40) assert.deepEqual([letters > 5 * RUNS, must.filter((f) => !seen.has(f))], [true, []], `туршилт өөрөө ажилласан байх ёстой: ${letters} захидал`);
});
