// «Онлайн үзлэг» — САНАМСАРГҮЙ саатлын туршилт: серверийн ЖИНХЭНЭ код (гурван «instance»), хуурамч сан, Google, UB Beauty. Зэрэг ирсэн
// ажлуудын дунд хүсэлт тасрах, биелсэн боловч хариу нь алдагдах эсвэл 503 гэж ирэх, хожуу биелэх, функц дундуураа унтрах, Google-ийн зөвшөөрөл тасрах,
// UB Beauty саатах, ресепшн цаг / эмч солих, цуцлах, хаяг засах — бүгд санамсаргүй дарааллаар. Үргэлж биелэх ёстой дүрэм:
//   1. Нэг үзлэгт нэгээс олон идэвхтэй тэмдэглэл ХЭЗЭЭ Ч байхгүй. Юу ч өөрчлөөгүй PATCH, давхар үүсгэх оролдлого (409) байхгүй —
//      хэнд ч давхар захидал очихгүй.
//   2. Үйлчлүүлэгчид «илгээлээ», «цуцлагдсан» гэж харуулсан бол Google-д үнэхээр тийм байна (цаг, хаяг).
//   3. Саатал арилмагц урилга UB Beauty-тэй таарна; цуцлагдсан бол тэмдэглэл үлдэхгүй; админд гацсан тэмдэг үлдэхгүй.
//   4. Захидал (урилга, «цуцлагдлаа», «өөр эмчид шилжлээ»): нэг удаа шийдсэн нь нэг удаа очно; очсон нь тодорхой БИШ байсан бол л, ганцхан
//      удаа давтагдана (админ «Дахин илгээх» дарснаас бусад); «илгээсэн» гэж тэмдэглэсэн бол үнэхээр очсон, давталтын дараа ч очоогүй байж
//      болзошгүй бол админд тэмдэгтэй.
//   5. Google өөрөө хэнд ч бичдэггүй тул хүн юу мэдэхийг манай захидал дангаараа шийднэ: эцэст нь хүн бүрд (үйлчлүүлэгч, ХОЁР эмч) хамгийн
//      сүүлд очсон захидал бодит байдалтай таарна — үзлэгтэй хүн одоогийн цаг, холбоостой урилгатай; болохоо больсон үзлэгийн урилгатайгаа
//      үлдсэн хүн байхгүй.
// Дараалал тогтмол (seed): унасан дугаарыг `CHAOS_FIRST=<seed> CHAOS_RUNS=1`, удаан туршилтыг `CHAOS_RUNS=2000` гэж ажиллуулна.
// Сүлжээгүй. Бүх нэр, утас, хаяг ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { eventId, flagsOf, inviteState, LETTERS, letterState, publicView, readConsult, wantedLetter } from '../../api/_lib/consult/flow.js';
import { inviteMail } from '../../api/_lib/consult/invite-mail.js';
import { noticeMail } from '../../api/_lib/consult/notice-mail.js';
import { readSettings } from '../../api/_lib/consult/settings.js';
import { DOCTORS_DOC, SETTINGS_DOC } from '../../api/_lib/consult/store.js';
import { CONSULT_SERVICE_ID } from '../../assets/js/consult-rules.js';
import { bid, consultEnv, DAY, DOC1, DOC1_MAIL, DOC2, DOC2_MAIL, GUEST, HOUR, MIN, random, SENDER, T0 } from './_consult-env.mjs';
import { SCOPES } from './_fake-google.mjs';

const FIRST = Number(process.env.CHAOS_FIRST) || 1;
const RUNS = Number(process.env.CHAOS_RUNS) || 40;
const OTHER_SERVICE = '11111111-1111-4111-8111-111111111111';
const ADMIN = { email: 'hello@skinaid.mn' };
const never = new Promise(() => {});

/** Захидал бүрийн хүн → баримтын талбар (өмнөх эмч мөн) */
const PEOPLE = { ...LETTERS, former: 'letterFormer' };
/** Энгийн текстээс нь: урилга бол цаг, хэн, холбоос; «энэ үзлэг танд болохгүй» бол `end`, цаг */
function mailFacts(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^(?:(?:Товлосон|Шинэ|Цуцлагдсан) цаг|(?:Цуцлагдсан|Шилжсэн) үзлэг): /.test(l));
  const time = lines[at].split(': ')[1];
  // Цуцлагдсан, шилжсэнийг хэлэхдээ ХЭНИЙ үзлэг болохыг эмчид нэрлэнэ
  return /^(?:Цуцлагдсан|Шилжсэн) /.test(lines[at]) ? ['end', time.split(' (')[0], lines.find((l) => l.startsWith('Үйлчлүүлэгч: ')) ?? ''] : [time, lines[at + 1], lines.find((l) => l.startsWith('https://meet.google.com/'))];
}
/** Хаяг нь аль эмчийнх вэ (`emch….neg@`, `emch….hoyor@`); '' = үйлчлүүлэгч */
const doctorOf = (to) => (/neg@/.test(to) ? DOC1.id : /hoyor@/.test(to) ? DOC2.id : '');

/** Нэг зохиомол «өдөр». @returns {Promise<{ problems: string[], sent: number, letters: number, ended: number, repeated: number, killed: number }>} */
async function world(seed, openMeet) {
  const R = random(seed);
  const int = (n) => Math.floor(R() * n);
  const pick = (list) => list[int(list.length)];
  const chance = (p) => R() < p;
  const problems = new Set();
  let e = null;
  let faults = false;
  let killed = 0;
  const visits = [];
  /**
   * Үзлэг, хүн бүрийн (үйлчлүүлэгч, эмч тус бүр: эмч солигдоход талбар нь өөр болдог) захидлын «ээлж»: ӨӨР захидал (`sig`) илгээхээр тэмдэглэх
   * («sending») бүрд нэмэгдэнэ — цаг шилжээд буцсан бол дахин мэдэгдэх нь зөв. Татгалзагдаад өмнөх рүүгээ буцсан нь шинэ ээлж БИШ: дараа нь
   * ижил захидал очвол давхардсан гэсэн үг. `known` = энэ ээлжийн захидал очсон нь санд тэмдэглэгдсэн.
   */
  const claims = new Map();
  const turns = [];                          // Gmail хүлээж авсан захидал бүрийн мөчид claims-ийн ээлж
  function watchClaims() {
    for (const { id } of visits) {
      for (const [who, field] of Object.entries(PEOPLE)) {
        const { state, sig, doc } = e.doc(id)?.[field] ?? {};
        const key = `${id} ${who === 'customer' ? who : doc}`;
        const last = claims.get(key) ?? { sig: '', turn: 0 };
        if (state === 'sending' && sig !== last.sig) claims.set(key, { sig, turn: last.turn + 1, known: false });
        else if (state === 'sent' && sig === last.sig) last.known = true;
      }
    }
  }

  /* ---------- Саатал ---------- */
  const jobs = new AsyncLocalStorage();      // ажил (функцийн нэг дуудлага) бүр: { at, max, dead, kill }
  const late = [];                           // манай тал хүлээхээ больсон ч Google дээр ХОЖУУ биелэх хүсэлтүүд
  const pass = async (ms) => {
    e.clock.t += ms;
    for (const x of late.filter((y) => y.at <= e.clock.t)) { late.splice(late.indexOf(x), 1); await x.go(); }
  };
  const die = () => { const job = jobs.getStore(); if (job && !job.dead) { job.dead = true; killed += 1; job.kill(null); } return job ? never : null; };
  /** Дарааллыг холино; функц унтарсан эсвэл хугацаа нь дууссан бол цааш юу ч хийхгүй */
  const step = async () => {
    for (let i = int(5); i > 0; i -= 1) await null;
    if (chance(0.3)) await new Promise((r) => { setImmediate(r); });
    const job = jobs.getStore();
    if (job && (job.dead || e.clock.t - job.at > job.max)) await die();
  };
  const timeout = () => new DOMException('t', 'TimeoutError');
  const wrap = {
    fs: (f) => async (url, init) => {
      await step();
      if (faults && chance(0.012)) throw new TypeError('fetch failed');
      const res = await f(url, init);
      watchClaims();
      if (faults && chance(0.01)) await die();                                             // бичээд унтарсан
      await step();
      return res;
    },
    google: (f) => async (url, init) => {
      await step();
      await pass(int(2500));
      await step();
      const x = faults ? R() : 1;
      if (x < 0.04) throw new TypeError('fetch failed');                                    // явсангүй
      if (x < 0.10) { await f(url, init); throw timeout(); }                                // биелсэн, хариу алдагдсан
      if (x < 0.14 && !String(url).includes('oauth2')) { late.push({ at: e.clock.t + int(30_000), go: () => f(url, init) }); throw timeout(); }
      if (x < 0.155) return new Response('{}', { status: 503 });                            // явсангүй, 503
      if (x < 0.17) { await f(url, init); return new Response('{}', { status: 503 }); }     // биелсэн ч 503
      if (x < 0.185) await die();                                                           // явуулахын өмнө унтарсан
      const res = await f(url, init);
      if (x < 0.215) await die();                                                           // явуулаад унтарсан
      await step();
      return res;
    },
    ub: (f) => async (url, init) => {
      await step();
      await pass(int(700));
      if (faults && chance(0.05)) throw new TypeError('fetch failed');
      return f(url, init);
    },
  };

  /* ---------- Орчин: 3 instance, 1–2 бүртгэгдсэн захиалга ---------- */
  e = await consultEnv({ connected: false, wrap, scopes: [SCOPES.calendar, SCOPES.gmail, ...(openMeet ? [SCOPES.meet] : [])] });
  const mails = { [DOC1.id]: DOC1_MAIL, [DOC2.id]: DOC2_MAIL };
  const saveSettings = () => {
    e.setSettings({ openMeet, doctors: [DOC1, DOC2].map((d) => ({ ...d, email: mails[d.id] })) });
    e.setSeen(Object.values(mails));
  };
  saveSettings();
  await e.connect();
  // Google-д БИЕЛСЭН бичилт бүрийг ажиглана
  const face = (ev) => ev && JSON.stringify([ev.status, ev.start, ev.end, (ev.attendees ?? []).map((a) => a.email).sort(), ev.extendedProperties]);
  const real = e.g.fetchImpl;
  e.g.fetchImpl = async (url, init) => {
    const id = (/\/events\/([a-v0-9]+)/.exec(String(url)) || [])[1];
    const before = face(e.g.events.get(id));
    const res = await real(url, init);
    if (e.g.mails.length > turns.length) turns.push(new Map([...claims].map(([k, v]) => [k, { ...v }])));
    if (init.method === 'PATCH' && id && res.status === 200 && before === face(e.g.events.get(id))) problems.add('юу ч өөрчлөөгүй PATCH');
    if (init.method === 'POST' && /\/events(\?|$)/.test(String(url)) && res.status === 409) problems.add('давхар үүсгэх оролдлого (409)');
    return res;
  };
  const instances = [e, e.instance(), e.instance()];
  const job = (max, fn) => new Promise((resolve) => {
    jobs.run({ at: e.clock.t, max, dead: false, kill: resolve }, async () => { try { resolve(await fn()); } catch (x) { resolve({ threw: x }); } });
  });
  const site = (at, body) => job(30_000, () => e.post(body, { handler: at.site }));
  const admin = (at, body) => job(30_000, () => at.admin.handle(body, ADMIN, e.clock.t));
  /** «Урилга дахин илгээх»: цонхонд нэрлэсэн хүмүүс (`resendTo`) нь хуудас НЭЭСЭН үеийнх — энэ хооронд бүх юм өөрчлөгдсөн байж болно */
  const pages = new Map();
  async function press(at, id) {
    if (!pages.has(id) || chance(0.5)) {
      const seen = await admin(at, { action: 'visit', id });
      if (seen && seen.body && seen.body.ok) pages.set(id, seen.body.visit.resendTo);
    }
    const to = pages.get(id);
    const r = await admin(at, { action: 'visit-resend', id, to });
    if (to && r && r.body && r.body.how === 'mail' && r.body.who.some((who) => !to.includes(who))) problems.add('цонхонд нэрлээгүй хүнд дахин илгээсэн');
  }
  const sweep = () => job(60_000, () => e.sweep(pick(instances).cron));

  /** Минут нь үзлэгийн дугаар: захидал алинынх болохыг цагаас нь мэднэ */
  const time = (n) => T0 + 3 * DAY + int(120) * HOUR + n * MIN;
  for (let n = 1 + int(2); n > 0; n -= 1) {
    const id = bid(n);
    e.fub.book(id, { startMs: time(n), doctor: pick([DOC1, DOC2]) });
    let token = '';
    for (let i = 0; !token; i += 1) {
      faults = i < 4;
      const got = await site(pick(instances), { action: 'start', key: e.key, id, rev: e.rev, agree: true, ...GUEST, lastName: ['Нэгдүгээр', 'Хоёрдугаар'][n - 1], email: `zochin${n}@example.com` });
      token = (got && got.json && got.json.token) || '';
    }
    visits.push({ id, token, n, paid: false });
  }

  /* ---------- Дүрэм ---------- */
  const live = (id) => [...e.g.events.values()].filter((ev) => ev.status === 'confirmed' && mine(id).has(ev.id));
  const ids = new Map();
  const mine = (id) => { if (!ids.has(id)) ids.set(id, new Set(Array.from({ length: 40 }, (_, k) => eventId(id, k + 1)))); return ids.get(id); };
  const now = () => readSettings(e.ffs.read(SETTINGS_DOC), e.ffs.read(DOCTORS_DOC).seen);
  /** Gmail-ийн ҮНЭХЭЭР хүлээж авсан захидлууд: үзлэг, хүнээр нь (үйлчлүүлэгч, эмч бүр) */
  const posted = new Map();
  /** Энэ хүнд хамгийн сүүлд очсон нь */
  const latest = (id, person) => posted.get(`${id} ${person}`)?.at(-1);
  let counted = 0;
  let repeated = 0;
  let ended = 0;
  function collect() {
    for (; counted < e.g.mails.length; counted += 1) {
      const m = e.g.mails[counted];
      const text = e.g.mailParts(m.mime)['text/plain'];
      const facts = mailFacts(text);
      const end = facts[0] === 'end';
      const doctor = doctorOf(m.to);
      const owner = visits.find(({ n }) => n === Number(/ \d\d:(\d\d)/.exec(facts[end ? 1 : 0])[1]));
      if (end) ended += 1;
      else {
        if (![...e.g.events.values()].some((ev) => ev.hangoutLink === facts[2] && mine(owner.id).has(ev.id))) problems.add('өөр үзлэгийн Meet холбоостой урилга');
        if (facts[1].startsWith('Үйлчлүүлэгч: ') !== Boolean(doctor)) problems.add('урилга өөр хүнд очсон');
      }
      const key = `${owner.id} ${doctor || 'customer'}`;
      const list = posted.get(key) ?? [];
      posted.set(key, list);
      const { turn, known } = turns[counted].get(key);
      const byHand = text.includes('дахин илгээж байна');
      const same = list.filter((x) => x.turn === turn && !x.byHand).length;
      if (!byHand && same > 1) problems.add('нэг хүнд ижил захидал хоёроос олон удаа');
      if (!byHand && same && known) problems.add('очсон нь тодорхой захидлыг давтсан');
      if (!byHand && same) repeated += 1;
      list.push({ to: m.to, facts, end, turn, byHand });
    }
  }
  /** Одоогийн мэдээлэлтэй урилга */
  const current = (c, to) => mailFacts(inviteMail({ to, lastName: c.lastName, firstName: c.firstName, doctorName: c.doctorName, startMs: c.startMs, endMs: c.endMs, meet: c.inv.meet }).text);
  /** «Илгээсэн» гэж тэмдэглэсэн захидал үнэхээр, одоогийн мэдээллээр, СҮҮЛД нь очсон байх ёстой */
  function lookLetters(c) {
    for (const [who, field] of Object.entries(PEOPLE)) {
      const want = wantedLetter(c, now(), who, e.clock.t);
      if (!want || c[field].sig !== want.sig || c[field].state !== 'sent') continue;
      const got = latest(c.id, who === 'customer' ? who : c[field].doc);
      const facts = want.end ? mailFacts(noticeMail({ kind: want.end, to: who === 'customer' ? who : 'doctor', lastName: c.lastName, firstName: c.firstName, startMs: want.start, nowMs: e.clock.t }).text) : current(c, who);
      if (!got || String([got.to, ...got.facts]) !== String([want.to, ...facts])) problems.add(`«илгээсэн» гэсэн захидал очоогүй эсвэл хуучин (${who}${want.end ? ', цуцлалт' : ''})`);
    }
    // Админы жагсаалтад «илгээсэн» / «мэдэгдсэн» гэж харагдаж байгаа бол
    const last = latest(c.id, 'customer');
    const shown = inviteState(c, now(), e.clock.t);
    if (shown === 'sent' && (!last || last.end || last.to !== c.email)) problems.add('админд «илгээсэн» гэсэн ч үйлчлүүлэгчийн хаягт урилга очоогүй');
    if (shown === 'end_sent' && !(last && last.end)) problems.add('админд «мэдэгдсэн» гэсэн ч үйлчлүүлэгч цуцлагдсаныг мэдэхгүй');
  }
  function look() {
    collect();
    for (const { id } of visits) {
      const events = live(id);
      if (events.length > 1) problems.add(`нэг үзлэгт ${events.length} идэвхтэй тэмдэглэл`);
      const doc = e.doc(id);
      if (!doc) continue;
      const c = readConsult(id, doc);
      lookLetters(c);
      const told = publicView(c, now(), e.clock.t);
      if (told.state !== 'booked' || told.invite.state !== 'sent' || c.endMs <= e.clock.t) continue;
      const last = latest(id, 'customer');
      if (letterState(c.letterCustomer, e.clock.t) !== 'unsure' && (!last || last.to !== c.email || last.facts[0] !== current(c, 'customer')[0])) problems.add('сайтад «илгээлээ» гэсэн ч одоогийн цагтай урилга очоогүй');
      if (events.length !== 1) problems.add('«илгээлээ» гэсэн ч урилга алга');
      else if (Date.parse(events[0].start.dateTime) !== c.startMs) problems.add('«илгээлээ» гэсэн ч цаг нь өөр');
      else if (!events[0].attendees.some((a) => a.email === c.email)) problems.add('«илгээлээ» гэсэн ч хаяг нь өөр');
    }
  }

  /* ---------- Санамсаргүй үйл явдлууд ---------- */
  function reception(v) {
    const row = e.fub.rows.get(v.id);
    const x = R();
    if (row.status === 'pending_payment') {
      if (x < 0.75) { e.fub.pay(v.id); v.paid = true; } else if (x < 0.85) e.fub.set(v.id, { status: 'cancelled', pay: 'expired' });
    } else if (row.status === 'confirmed') {
      if (x < 0.25) { const startMs = time(v.n); e.fub.set(v.id, { startMs, endMs: startMs + 20 * MIN }); }
      else if (x < 0.4) e.fub.set(v.id, { doctor: row.doctor.id === DOC1.id ? DOC2 : DOC1 });
      else if (x < 0.55) e.fub.set(v.id, { status: 'cancelled', pay: pick(['paid', 'refund_required', 'cancelled']) });
      else if (x < 0.58) e.fub.set(v.id, { service: OTHER_SERVICE });
    } else if (row.pay === 'expired' && x < 0.2) e.fub.set(v.id, { pay: 'refund_required' });
    else if (v.paid && x < 0.35) e.fub.set(v.id, { status: 'confirmed', pay: 'paid', service: CONSULT_SERVICE_ID });
  }
  let ubBack = 0;
  let revoked = false;
  let nextSweep = e.clock.t + 5 * MIN;
  faults = true;
  for (let left = 10 + int(18); left > 0; left -= 1) {
    await pass(pick([0, 1000, 5000, 20_000, MIN, 130_000, 5 * MIN, 20 * MIN, HOUR]));
    if (ubBack && e.clock.t > ubBack) { e.fub.state.fail = null; ubBack = 0; }
    if (chance(0.55)) reception(pick(visits));
    if (chance(0.06)) {
      e.fub.state.fail = pick([new TypeError('fetch failed'), { status: 401, body: '{}' }, { status: 503, body: '{}' }, { status: 404, body: { error: { code: 'NOT_FOUND' } } }]);
      ubBack = e.clock.t + int(40) * MIN;
    }
    if (!revoked && chance(0.04)) { e.g.revokeAll(SENDER); revoked = true; }
    else if (revoked && chance(0.4)) { faults = false; await e.connect(); faults = true; revoked = false; }
    if (chance(0.05)) { const d = pick([DOC1, DOC2]); mails[d.id] = `emch${int(9)}.${d === DOC1 ? 'neg' : 'hoyor'}@example.org`; saveSettings(); }
    const work = [];
    for (let n = 1 + int(4); n > 0; n -= 1) {
      const at = pick(instances);
      const { id, token, n: who } = pick(visits);
      const x = R();
      if (x < 0.4) work.push(site(at, { action: 'status', id, token }));
      else if (x < 0.6) work.push(sweep());
      else if (x < 0.7) work.push(site(at, { action: 'fix-email', id, token, email: `shine${int(5)}.${who}@example.com` }));
      else if (x < 0.76) work.push(admin(at, { action: 'visit-email', id, email: `admin${int(5)}.${who}@example.com` }));
      else work.push(x < 0.9 ? admin(at, { action: 'visit-check', id }) : press(at, id));
    }
    if (e.clock.t >= nextSweep) { work.push(sweep()); nextSweep = e.clock.t + 5 * MIN; }
    await Promise.all(work);
    look();
  }

  /* ---------- Саатал арилсан: шалгагч дангаараа бүгдийг гүйцээнэ ---------- */
  faults = false;
  e.fub.state.fail = null;
  if (revoked) await e.connect();
  await pass(3 * MIN);
  for (let n = 13 * 4; n > 0; n -= 1) { await pass(15 * MIN); await sweep(); }
  look();
  for (const { id } of visits) {
    const row = e.fub.rows.get(id);
    const doc = e.doc(id);
    const events = live(id);
    if (row.status === 'confirmed' && row.service === CONSULT_SERVICE_ID) {
      const guests = events.length === 1 ? events[0].attendees.map((a) => a.email).filter((x) => x !== SENDER).sort() : [];
      if (!doc || events.length !== 1) problems.add(`баталгаажсан үзлэгт ${events.length} урилга`);
      else if (Date.parse(events[0].start.dateTime) !== row.startMs) problems.add('эцэст: урилгын цаг UB Beauty-ээс зөрсөн');
      else if (String(guests) !== String([doc.email, mails[row.doctor.id]].sort())) problems.add('эцэст: урилгын зочид зөрсөн');
      else if (doc.inv.state !== 'sent' || !doc.inv.meet || (openMeet && doc.inv.access !== 'open')) problems.add('эцэст: урилгын тэмдэглэгээ дутуу');
    } else if (events.length) problems.add('эцэст: байх ёсгүй урилга үлдсэн');
    if (!doc) continue;
    const c = readConsult(id, doc);
    // Захидал: хүн бүрд одоогийн мэдээллээр явсан, эсвэл давтсан нь ч тодорхойгүй (цаашид явуулахгүй, админд тэмдэгтэй)
    const unsure = [];
    for (const [who, field] of Object.entries(PEOPLE)) {
      const want = wantedLetter(c, now(), who, e.clock.t);
      if (!want) continue;
      const state = letterState(c[field], e.clock.t);
      if (c[field].sig !== want.sig || !['sent', 'unsure'].includes(state)) problems.add(`эцэст: захидал дутуу (${who}: ${state})`);
      if (state === 'unsure') unsure.push(who === 'customer' ? who : c[field].doc);
    }
    // Дүрмийн функцээс ҮЛ ХАМААРАН: хүн бүр хамгийн сүүлд юу уншсан бэ
    const on = row.status === 'confirmed' && row.service === CONSULT_SERVICE_ID;
    for (const person of ['customer', DOC1.id, DOC2.id]) {
      if (unsure.includes(person)) continue;
      const last = latest(id, person);
      const [to, side] = person === 'customer' ? [doc.email, person] : [mails[person], 'doctor'];
      if (on && (person === 'customer' || person === row.doctor.id)) {
        if (!last || String([last.to, ...last.facts]) !== String([to, ...current(c, side)])) problems.add(`эцэст: үзлэгтэй хүн одоогийн урилгагүй (${side})`);
      } else if (last && !last.end) problems.add(`эцэст: болохоо больсон үзлэгийн урилгатайгаа үлдсэн (${side})`);
    }
    // Буцаалтын тэмдэг бодит; хуурамч UB Beauty хугацаа дууссан захиалгыг өөрөө цуцалдаггүй тул `stuck` мөн
    const doubt = ['letter_unsure', 'cancel_failed'];
    const expected = ['refund', 'paid_cancelled', ...(row.status === 'pending_payment' ? ['stuck'] : []), ...(unsure.length ? doubt : [])];
    const all = flagsOf(c, now(), e.clock.t);
    const flags = all.filter((f) => !expected.includes(f));
    if (flags.length) problems.add(`эцэст: админд гацсан тэмдэг (${flags})`);
    if (unsure.length && !doubt.some((f) => all.includes(f))) problems.add('эцэст: очсон эсэх тодорхойгүй захидал админд тэмдэггүй');
  }
  return { problems: [...problems], sent: e.g.changes.filter((x) => x.kind === 'invite').length, letters: counted, ended, repeated, killed };
}

test(`санамсаргүй саатал × ${RUNS}: урилга давхардахгүй, худал «илгээлээ» гэхгүй, эцэст нь UB Beauty-тэй таарна`, async () => {
  const bad = [];
  let sent = 0;
  let letters = 0;
  let ended = 0;
  let repeated = 0;
  let killed = 0;
  for (let seed = FIRST; seed < FIRST + RUNS; seed += 1) {
    const r = await world(seed, seed % 4 === 0);
    if (r.problems.length) bad.push({ seed, problems: r.problems });
    sent += r.sent;
    letters += r.letters;
    ended += r.ended;
    repeated += r.repeated;
    killed += r.killed;
  }
  assert.deepEqual(bad, []);
  if (RUNS >= 40) assert.ok(sent > RUNS && letters > 2 * RUNS && ended > RUNS && repeated > RUNS / 10 && killed > RUNS, `туршилт өөрөө ажилласан байх ёстой: ${sent} тэмдэглэл, ${letters} захидал (${ended} цуцлалт, шилжилт, ${repeated} давтагдсан), ${killed} унтарсан ажил`);
});
