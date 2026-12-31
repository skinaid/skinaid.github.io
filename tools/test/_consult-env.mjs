// Тестийн туслах (тест биш): «Онлайн үзлэг»-ийн серверийн бүх хэсгийг ЖИНХЭНЭ кодоор угсарна — сан, Google = санах ойн хуурамч
// (_fake-firestore.mjs, _fake-google.mjs), UB Beauty = энд байгаа жижиг хуурамч жагсаалт, цаг = гараар урагшлуулдаг. Сүлжээгүй.
// Бүх нэр, утас, хаяг, дугаар ЗОХИОМОЛ.
import './_no-network.mjs';
import { randomBytes } from 'node:crypto';
import { ADMIN_EMAILS, AuthError } from '../../api/_lib/admin-auth.js';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { createStaffAlerts } from '../../api/_lib/consult/alerts.js';
import { createCalendar } from '../../api/_lib/consult/calendar.js';
import { createDoctorHandler } from '../../api/_lib/consult/doctor-api.js';
import { createFormHandler } from '../../api/_lib/consult/form-api.js';
import { createGoogleConnection } from '../../api/_lib/consult/google-oauth.js';
import { createMailer } from '../../api/_lib/consult/mailer.js';
import { createMeet } from '../../api/_lib/consult/meet.js';
import { createConsultPublicHandler } from '../../api/_lib/consult/public-api.js';
import { createRunner } from '../../api/_lib/consult/runner.js';
import { noticeRev, readSettings } from '../../api/_lib/consult/settings.js';
import { createConsultStore, DOCTORS_DOC, SETTINGS_DOC } from '../../api/_lib/consult/store.js';
import { createConsultCron } from '../../api/_lib/consult/sweep.js';
import { CONSULT_SENDER_EMAIL, CONSULT_SENDER_NAME } from '../../api/_lib/consult/texts.js';
import { formToken, formUrl, testKey } from '../../api/_lib/consult/tokens.js';
import { createUbConsult } from '../../api/_lib/consult/ub-consult.js';
import { createUnlinked } from '../../api/_lib/consult/unlinked.js';
import { createVisitsAdmin } from '../../api/_lib/consult/visits-admin.js';
import { CONSULT_SERVICE_ID } from '../../assets/js/consult-rules.js';
import { createFakeFirestore } from './_fake-firestore.mjs';
import { createFakeGoogle, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, SCOPES } from './_fake-google.mjs';

export const T0 = Date.parse('2027-01-10T02:00:00Z');   // УБ 10:00, Ням
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
export const TOKEN_KEY = 'k'.repeat(40);
export const CRON_SECRET = 'cron-secret-for-tests';
export const UB_KEY = `sk_live_${'T'.repeat(43)}`;        // хэлбэрийн жишээ — жинхэнэ түлхүүр биш
export const DOC1 = { id: '8bf02f98-96a1-4f7b-8c64-fac6d0ff6af8', name: 'Зохиомол эмч Нэг' };
export const DOC2 = { id: '8545893f-510b-4d53-8dda-f09a2a0cb45d', name: 'Зохиомол эмч Хоёр' };
export const DOC1_MAIL = 'emch.neg@example.org';
export const DOC2_MAIL = 'emch.hoyor@example.org';
export const GUEST = { lastName: 'Бат', firstName: 'Болд', email: 'bold@example.com', phone: '99112233' };
/** Асуумжийн бүрэн зөв хариулт: тууралттай эрэгтэй, яаралтай шинжгүй */
export const ANSWERS = {
  terms: true, consent: true, who: 'self', age: '34', sex: 'male', signs: ['none'], complaint: ['rash'], story: 'Гарт улаан тууралт гарсан.', where: ['arm'],
  since: 'week', symptoms: ['itch'], treated: 'no', meds: 'no', allergy: 'no', illness: 'no',
};
export const SENDER = CONSULT_SENDER_EMAIL;
/** Seed-тэй санамсаргүй тоо (mulberry32): санамсаргүй туршилт бүр дахин давтагдана */
export const random = (a) => () => {
  a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
/** UUID хэлбэрийн дугаар: bid(1), bid(2) … */
export const bid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/**
 * Хуурамч UB Beauty: GET /bookings/{id}, GET /doctors. `fail` тавибал дараагийн хүсэлт бүр түүгээр хариулна. `calls` = захиалгын уншилт,
 * `probes` = эмч нарын жагсаалт (шалгагч ажиллагаа бүрдээ нэг асуудаг). Өөр эмнэлгийн түлхүүрийг дуурайхад: `rows`, `state.doctors` хоосон.
 */
export function createFakeUb({ now }) {
  const rows = new Map();
  const calls = [];
  const probes = [];
  const state = { fail: null, doctors: [DOC1, DOC2] };
  const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  return {
    rows, calls, probes, state,
    /** Үйлчлүүлэгчийн хөтөч UB Beauty-д захиалга үүсгэснийг дуурайна (төлбөр хүлээж буй) */
    book(id, { startMs = now() + 2 * DAY, minutes = 20, doctor = DOC1, phone = GUEST.phone, name = 'Б.Болд', service = CONSULT_SERVICE_ID, status = 'pending_payment', pay = 'pending' } = {}) {
      rows.set(id, { id, startMs, endMs: startMs + minutes * MIN, doctor, phone, name, service, status, pay });
      return id;
    },
    set(id, patch) { Object.assign(rows.get(id), patch); },
    pay(id) { this.set(id, { status: 'confirmed', pay: 'paid' }); },
    async fetchImpl(url, init) {
      const u = new URL(String(url));
      const path = u.pathname.replace('/api/v1/web', '');
      (path === '/doctors' ? probes : calls).push({ url: String(url), method: init.method });
      if (init.headers['X-Api-Key'] !== UB_KEY) return reply(401, { error: { code: 'INVALID_KEY' } });
      if (state.fail) { const f = state.fail; if (f instanceof Error) throw f; return reply(f.status, f.body); }
      if (path === '/doctors') return reply(200, { doctors: state.doctors.map((d) => ({ ...d, title: 'Эмч', photo_url: null, staff_role: 'doctor' })), doctor_required: true, service_id: u.searchParams.get('service_id') });
      const r = rows.get(path.replace('/bookings/', ''));
      if (!r) return reply(404, { error: { code: 'NOT_FOUND', message: 'Захиалга олдсонгүй' } });
      return reply(200, {
        booking: {
          id: r.id, status: r.status, start: new Date(r.startMs).toISOString(), end: new Date(r.endMs).toISOString(), label: 'x', date: 'x',
          service: { id: r.service, name: 'Онлайн үзлэг', duration_min: 20, price: 30000, price_hidden: false }, doctor: r.doctor, created: 'x', sms_sent: false,
          payment: r.pay ? { provider: 'qpay', status: r.pay, amount: 30000, hold_expires_at: null, qr_text: 'QR', qr_image: null, short_url: null, deeplinks: [] } : null,
          customer: { name: r.name, phone: r.phone },
        },
      });
    },
  };
}

/** JPEG-ийн нэг хэсэг: тэмдэг, урт, бие */
export const jpegPart = (marker, body) => { const b = Buffer.from(body); const n = Buffer.alloc(2); n.writeUInt16BE(b.length + 2); return Buffer.concat([Buffer.from([0xff, marker]), n, b]); };
/**
 * Зохиомол зураг: бүтэц нь зөв JPEG (өнгө нь утгагүй). `meta` = хүрээний ӨМНӨ орох нэмэлт хэсгүүд, `tail` = төгсгөлийн дараах өгөгдөл
 * @param {{ w?: number, h?: number, frame?: number, meta?: Buffer[], fill?: number, tail?: Buffer }} [o]
 */
export function photoOf({ w = 1200, h = 900, frame = 0xc0, meta = [], fill = 64, tail = Buffer.alloc(0) } = {}) {
  const size = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), jpegPart(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0'), ...meta, jpegPart(0xdb, Buffer.alloc(65, 1)), jpegPart(frame, size), jpegPart(0xc4, Buffer.alloc(20, 1)),
    jpegPart(0xda, [1, 1, 0, 0, 63, 0]), Buffer.alloc(fill, 0x5a), Buffer.from([0xff, 0]), Buffer.from([0xff, 0xd9]), tail,
  ]);
}

/** Хуурамч зургийн сан (photo-store.js-ийн гадаргуу): санах ойд, `fail` тавибал дараагийн үйлдэл бүр түүгээр унана */
export function createFakePhotos({ on = true } = {}) {
  const files = new Map();   // «<үзлэг>/<файл>» → Buffer
  const calls = [];
  const state = { on, fail: null };
  const run = async (name, visit, file, work) => { calls.push({ name, visit, file }); if (state.fail) throw state.fail; return work(); };
  return {
    files, calls, state,
    configured: () => state.on,
    put: (v, p, bytes) => run('put', v, p, () => { files.set(`${v}/${p}`, bytes); }),
    get: (v, p) => run('get', v, p, () => files.get(`${v}/${p}`) ?? null),
    remove: (v, p) => run('remove', v, p, () => { files.delete(`${v}/${p}`); }),
    removeAll: (v, keep = () => false) => run('removeAll', v, '', () => { for (const k of [...files.keys()]) if (k.startsWith(`${v}/`) && !keep(k.slice(v.length + 1))) files.delete(k); }),
    /** Тухайн үзлэгийн файлууд */
    of: (v) => [...files.keys()].filter((k) => k.startsWith(`${v}/`)).map((k) => k.slice(v.length + 1)).sort(),
  };
}

/**
 * @param {{ settings?: object, seen?: string[], connected?: boolean, scopes?: string[], t?: number, photos?: boolean,
 *   wrap?: { fs?: (f: Function) => Function, google?: (f: Function) => Function, ub?: (f: Function) => Function } }} [o]
 *   wrap = гадны хүсэлт бүрийг ороох (саатал дуурайхад — consult-chaos.test.mjs)
 *   photos = зургийн сан холбогдсон (асуумж ажиллана). Анхдагч: холбогдоогүй — асуумжийн тухай юу ч гарахгүй
 */
export async function consultEnv(o = {}) {
  const clock = { t: o.t ?? T0 };
  const now = () => clock.t;
  const ffs = createFakeFirestore();
  const wrap = { fs: (f) => f, google: (f) => f, ub: (f) => f, ...o.wrap };
  const fs = createFirestore({ projectId: 'skinaid-mn', getAccessToken: async () => 'fake-firestore-token', fetchImpl: wrap.fs(ffs.fetchImpl) });
  const g = createFakeGoogle({ now });
  const hooks = { beforeGoogle: null, beforeUb: null };
  const gFetch = wrap.google(async (url, init) => { if (hooks.beforeGoogle) await hooks.beforeGoogle(String(url), init); return g.fetchImpl(url, init); });
  const fub = createFakeUb({ now });
  const ubFetch = wrap.ub(async (url, init) => { if (hooks.beforeUb) await hooks.beforeUb(String(url)); return fub.fetchImpl(url, init); });
  const photos = createFakePhotos({ on: o.photos === true });
  const logs = [];
  const log = (m) => logs.push(m);
  /** Эмчийн хуудасны нэвтрэлт: token = и-мэйл хаяг нь (гарын үсгийн шалгалт messenger-admin-api.test.mjs-д) */
  const signIn = (store) => async (token) => {
    const email = String(token).replace('_at_', '@');
    const known = ADMIN_EMAILS.includes(email) || (await store.settings()).doctors.some((d) => d.email && d.email === email.toLowerCase());
    if (!known) throw new AuthError(token ? 'not_admin' : 'no_token');
    return { email };
  };
  /** Шинэ «instance»: санах ойн кэш, token, саяхны уншилтгүй (Vercel-ийн өөр функцийг дуурайна) */
  const instance = () => {
    const google = createGoogleConnection({ fs, config: { clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, tokenKey: TOKEN_KEY }, fetchImpl: gFetch, now });
    const calendar = createCalendar({ getAccessToken: google.getAccessToken, fetchImpl: gFetch, sleep: async () => {}, now });
    const mailer = createMailer({ getAccessToken: google.getAccessToken, fetchImpl: gFetch, fromName: CONSULT_SENDER_NAME, fromEmail: google.sender });
    const meet = createMeet({ getAccessToken: google.getAccessToken, fetchImpl: gFetch });
    const ub = createUbConsult({ env: { UBBEAUTY_SECRET_KEY: UB_KEY }, fetchImpl: ubFetch });
    const store = createConsultStore({ fs, now });
    const runner = createRunner({ store, ub, calendar, meet, mailer, photos, formUrl: (c) => formUrl(TOKEN_KEY, c.id, c.form.ver), now, log });
    const formsReady = () => photos.configured();
    const unlinked = createUnlinked({ store, ub, now });
    const pilot = createUnlinked({ store, ub, now, pilot: true });
    const alerts = createStaffAlerts({ store, unlinked, google, mailer, formsReady, now, log });
    return {
      google, calendar, mailer, meet, ub, store, runner, unlinked, pilot, alerts,
      form: createFormHandler({ store, photos, tokenKey: TOKEN_KEY, ready: formsReady, now, log }),
      doctor: createDoctorHandler({ store, runner, photos, ready: formsReady, verifyIdToken: signIn(store), now, log }),
      site: createConsultPublicHandler({ store, runner, google, tokenKey: TOKEN_KEY, ready: () => true, formsReady, now, log }),
      cron: createConsultCron({ store, runner, google, ub, secret: CRON_SECRET, ready: () => true, jobs: { unlinked: unlinked.run, alerts: alerts.run, pilot: pilot.run }, now, log }),
      admin: createVisitsAdmin({ store, runner, unlinked, pilot, ub, google, tokenKey: TOKEN_KEY, cronReady: () => true, formsReady, now }),
    };
  };
  const e = { clock, now, ffs, fs, g, fub, photos, logs, hooks, instance, ...instance() };

  e.connect = async (scopes = o.scopes ?? [SCOPES.calendar, SCOPES.gmail]) => {
    const s = await e.google.start({ by: 'hello@skinaid.mn', meet: scopes.includes(SCOPES.meet) });
    await e.google.finish({ state: new URL(s.url).searchParams.get('state'), code: g.issueCode({ email: SENDER, scopes }), cookie: s.cookie });
  };
  e.setSettings = (v) => ffs.seed(SETTINGS_DOC, { v: 1, mode: 'test', minNoticeH: 3, openMeet: false, doctors: [{ ...DOC1, email: DOC1_MAIL }, { ...DOC2, email: DOC2_MAIL }], ...v }, encodeFields);
  e.setSettings(o.settings ?? {});
  /** Эмчийн хуудсанд нэвтэрч баталгаажсан хаягууд (settings.js `ok`) */
  e.setSeen = (seen) => ffs.seed(DOCTORS_DOC, { v: 1, seen }, encodeFields);
  e.setSeen(o.seen ?? [DOC1_MAIL, DOC2_MAIL]);
  if (o.connected !== false) await e.connect();
  g.calls.length = 0;
  ffs.calls.length = 0;

  e.rev = noticeRev(readSettings(o.settings ?? {}).notices);
  e.key = testKey(TOKEN_KEY);
  /** Сайтын хүсэлт (хөтчийн оронд) */
  e.post = async (body, { origin = 'https://www.skinaid.mn', contentType = 'application/json', raw, ip, handler = e.site } = {}) => {
    const headers = {};
    if (ip) headers['x-real-ip'] = ip;
    if (origin !== null) headers.Origin = origin;
    if (contentType !== null) headers['Content-Type'] = contentType;
    const res = await handler(new Request('https://www.skinaid.mn/api/consult', { method: 'POST', headers, body: raw ?? JSON.stringify(body) }));
    return { status: res.status, headers: res.headers, json: await res.json() };
  };
  /** Захиалга үүсгээд бүртгүүлнэ → түлхүүр */
  e.register = async (id, over = {}, booking = {}) => {
    e.fub.book(id, booking);
    const r = await e.post({ action: 'start', key: e.key, id, rev: e.rev, agree: true, ...GUEST, ...over });
    if (!r.json.ok) throw new Error(`register: ${JSON.stringify(r.json)}`);
    return r.json.token;
  };
  /** Бүртгүүлээгүй захиалга: UB Beauty-д орж төлөгдсөн, сайтын хуулбар нь л үлдсэн (unlinked.js) */
  e.stray = (id, booking = {}, { service = 'Онлайн үзлэг', at = clock.t, source = 'ub' } = {}) => {
    e.fub.book(id, { status: 'confirmed', pay: 'paid', ...booking });
    ffs.seed(`bookings/ub_${id}`, { source, status: 'new', ubId: id, service, date: '2027-01-12', time: '10:00', doctor: DOC1.name, createdAt: new Date(at) }, encodeFields);
    return id;
  };
  e.status = async (id, token, o2) => (await e.post({ action: 'status', id, token }, o2)).json;
  e.sweep = async (cron = e.cron) => { const res = await cron(new Request('https://www.skinaid.mn/api/cron/consult', { headers: { Authorization: `Bearer ${CRON_SECRET}` } })); return { status: res.status, json: await res.json() }; };
  /** Цагийг урагшлуулж, 5 минут тутам шалгагчийг ажиллуулна (Vercel cron шиг) */
  e.pass = async (ms, step = 5 * MIN) => { const until = clock.t + ms; while (clock.t < until) { clock.t = Math.min(until, clock.t + step); await e.sweep(); } };
  e.doc = (id) => ffs.read(`consults/${id}`);
  e.formDoc = (id) => ffs.read(`consult_forms/${id}`);
  const call = async (handler, url, headers, body) => {
    const res = await handler(new Request(`https://www.skinaid.mn${url}`, { method: 'POST', headers: { Origin: 'https://www.skinaid.mn', ...headers }, body }));
    const type = res.headers.get('content-type');
    return { status: res.status, headers: res.headers, ...(type.startsWith('image/') ? { bytes: Buffer.from(await res.arrayBuffer()) } : { json: await res.json() }) };
  };
  /** Асуумжийн холбоосын түлхүүр (захидалд очсоныг дуурайна) */
  e.link = (id, ver = 1) => formToken(TOKEN_KEY, id, ver);
  /** Хуудас шиг: илгээхдээ оруулсан бүх зургаа нэрлэнэ (`photos` өгвөл түүнийг) */
  const onPage = (id) => (e.formDoc(id)?.photos ?? []).filter((p) => !p.round).map((p) => p.id);
  e.ask = (action, id, more = {}, { token = e.link(id), handler = e.form, headers = {} } = {}) => call(handler, '/api/consult-form', { 'Content-Type': 'application/json', ...headers },
    JSON.stringify({ action, id, token, ...(action === 'submit' || action === 'add' ? { photos: onPage(id) } : {}), ...more }));
  e.upload = (id, bytes, { kind = 'skin', photo = randomBytes(16).toString('hex'), token = e.link(id), handler = e.form, headers = {} } = {}) => call(handler, '/api/consult-form',
    { 'Content-Type': 'image/jpeg', 'X-Consult-Id': id, 'X-Consult-Token': token, 'X-Consult-Kind': kind, 'X-Consult-Photo': photo, ...headers }, bytes);
  /** Эмч, админы хуудас. as = нэвтэрсэн хаяг */
  e.see = (as, action, more = {}, { handler = e.doctor, headers = {} } = {}) => call(handler, '/api/consult-doctor',
    { 'Content-Type': 'application/json', Authorization: `Bearer ${as.replace('@', '_at_')}`, ...headers }, JSON.stringify({ action, ...more }));
  e.live = () => [...g.events.values()].filter((x) => x.status === 'confirmed');
  /** Асуумжид бүртгэгдсэн файлууд, дугаараар нь эрэмбэлсэн (`photos.of`-той тулгахад) */
  e.listed = (id) => (e.formDoc(id)?.photos ?? []).map((p) => p.file).sort();
  return e;
}
