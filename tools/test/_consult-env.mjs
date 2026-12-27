// Тестийн туслах (тест биш): «Онлайн үзлэг»-ийн серверийн бүх хэсгийг ЖИНХЭНЭ кодоор угсарна — сан, Google = санах ойн хуурамч
// (_fake-firestore.mjs, _fake-google.mjs), UB Beauty = энд байгаа жижиг хуурамч жагсаалт, цаг = гараар урагшлуулдаг. Сүлжээгүй.
// Бүх нэр, утас, хаяг, дугаар ЗОХИОМОЛ.
import './_no-network.mjs';
import { createFirestore, encodeFields } from '../../api/_lib/firestore.js';
import { createCalendar } from '../../api/_lib/consult/calendar.js';
import { createGoogleConnection } from '../../api/_lib/consult/google-oauth.js';
import { createMailer } from '../../api/_lib/consult/mailer.js';
import { createMeet } from '../../api/_lib/consult/meet.js';
import { createConsultPublicHandler } from '../../api/_lib/consult/public-api.js';
import { createRunner } from '../../api/_lib/consult/runner.js';
import { noticeRev, readSettings } from '../../api/_lib/consult/settings.js';
import { createConsultStore, SETTINGS_DOC } from '../../api/_lib/consult/store.js';
import { createConsultCron } from '../../api/_lib/consult/sweep.js';
import { CONSULT_SENDER_EMAIL, CONSULT_SENDER_NAME } from '../../api/_lib/consult/texts.js';
import { testKey } from '../../api/_lib/consult/tokens.js';
import { createUbConsult } from '../../api/_lib/consult/ub-consult.js';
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
export const SENDER = CONSULT_SENDER_EMAIL;
/** UUID хэлбэрийн дугаар: bid(1), bid(2) … */
export const bid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Хуурамч UB Beauty: GET /bookings/{id}, GET /doctors. `fail` тавибал дараагийн хүсэлт бүр түүгээр хариулна. */
export function createFakeUb({ now }) {
  const rows = new Map();
  const calls = [];
  const state = { fail: null, doctors: [DOC1, DOC2] };
  const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  return {
    rows, calls, state,
    /** Үйлчлүүлэгчийн хөтөч UB Beauty-д захиалга үүсгэснийг дуурайна (төлбөр хүлээж буй) */
    book(id, { startMs = now() + 2 * DAY, minutes = 20, doctor = DOC1, phone = GUEST.phone, service = CONSULT_SERVICE_ID, status = 'pending_payment', pay = 'pending' } = {}) {
      rows.set(id, { id, startMs, endMs: startMs + minutes * MIN, doctor, phone, service, status, pay });
      return id;
    },
    set(id, patch) { Object.assign(rows.get(id), patch); },
    pay(id) { this.set(id, { status: 'confirmed', pay: 'paid' }); },
    async fetchImpl(url, init) {
      const u = new URL(String(url));
      calls.push({ url: String(url), method: init.method });
      if (init.headers['X-Api-Key'] !== UB_KEY) return reply(401, { error: { code: 'INVALID_KEY' } });
      if (state.fail) { const f = state.fail; if (f instanceof Error) throw f; return reply(f.status, f.body); }
      const path = u.pathname.replace('/api/v1/web', '');
      if (path === '/doctors') return reply(200, { doctors: state.doctors.map((d) => ({ ...d, title: 'Эмч', photo_url: null, staff_role: 'doctor' })), doctor_required: true, service_id: u.searchParams.get('service_id') });
      const r = rows.get(path.replace('/bookings/', ''));
      if (!r) return reply(404, { error: { code: 'NOT_FOUND', message: 'Захиалга олдсонгүй' } });
      return reply(200, {
        booking: {
          id: r.id, status: r.status, start: new Date(r.startMs).toISOString(), end: new Date(r.endMs).toISOString(), label: 'x', date: 'x',
          service: { id: r.service, name: 'Онлайн үзлэг', duration_min: 20, price: 30000, price_hidden: false }, doctor: r.doctor, created: 'x', sms_sent: false,
          payment: r.pay ? { provider: 'qpay', status: r.pay, amount: 30000, hold_expires_at: null, qr_text: 'QR', qr_image: null, short_url: null, deeplinks: [] } : null,
          customer: { name: 'Б.Болд', phone: r.phone },
        },
      });
    },
  };
}

/**
 * @param {{ settings?: object, connected?: boolean, scopes?: string[], t?: number,
 *   wrap?: { fs?: (f: Function) => Function, google?: (f: Function) => Function, ub?: (f: Function) => Function } }} [o]
 *   wrap = гадны хүсэлт бүрийг ороох (саатал дуурайхад — consult-chaos.test.mjs)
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
  const logs = [];
  const log = (m) => logs.push(m);
  /** Шинэ «instance»: санах ойн кэш, token, саяхны уншилтгүй (Vercel-ийн өөр функцийг дуурайна) */
  const instance = () => {
    const google = createGoogleConnection({ fs, config: { clientId: FAKE_CLIENT_ID, clientSecret: FAKE_CLIENT_SECRET, tokenKey: TOKEN_KEY }, fetchImpl: gFetch, now });
    const calendar = createCalendar({ getAccessToken: google.getAccessToken, fetchImpl: gFetch, sleep: async () => {}, now });
    const mailer = createMailer({ getAccessToken: google.getAccessToken, fetchImpl: gFetch, fromName: CONSULT_SENDER_NAME, fromEmail: google.sender });
    const meet = createMeet({ getAccessToken: google.getAccessToken, fetchImpl: gFetch });
    const ub = createUbConsult({ env: { UBBEAUTY_SECRET_KEY: UB_KEY }, fetchImpl: ubFetch });
    const store = createConsultStore({ fs, now });
    const runner = createRunner({ store, ub, calendar, meet, mailer, now, log });
    return {
      google, calendar, mailer, meet, ub, store, runner,
      site: createConsultPublicHandler({ store, runner, tokenKey: TOKEN_KEY, ready: () => true, now, log }),
      cron: createConsultCron({ store, runner, google, secret: CRON_SECRET, ready: () => true, now, log }),
      admin: createVisitsAdmin({ store, runner, ub, tokenKey: TOKEN_KEY, cronReady: () => true, now }),
    };
  };
  const e = { clock, now, ffs, fs, g, fub, logs, hooks, instance, ...instance() };

  e.connect = async (scopes = o.scopes ?? [SCOPES.calendar, SCOPES.gmail]) => {
    const s = await e.google.start({ by: 'hello@skinaid.mn', meet: scopes.includes(SCOPES.meet) });
    await e.google.finish({ state: new URL(s.url).searchParams.get('state'), code: g.issueCode({ email: SENDER, scopes }), cookie: s.cookie });
  };
  e.setSettings = (v) => ffs.seed(SETTINGS_DOC, { v: 1, mode: 'test', minNoticeH: 3, openMeet: false, doctors: [{ ...DOC1, email: DOC1_MAIL }, { ...DOC2, email: DOC2_MAIL }], ...v }, encodeFields);
  e.setSettings(o.settings ?? {});
  if (o.connected !== false) await e.connect();
  g.calls.length = 0;
  ffs.calls.length = 0;

  e.rev = noticeRev(readSettings(o.settings ?? {}).notices);
  e.key = testKey(TOKEN_KEY);
  /** Сайтын хүсэлт (хөтчийн оронд) */
  e.post = async (body, { origin = 'https://www.skinaid.mn', contentType = 'application/json', raw, handler = e.site } = {}) => {
    const headers = {};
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
  e.status = async (id, token, o2) => (await e.post({ action: 'status', id, token }, o2)).json;
  e.sweep = async (cron = e.cron) => { const res = await cron(new Request('https://www.skinaid.mn/api/cron/consult', { headers: { Authorization: `Bearer ${CRON_SECRET}` } })); return { status: res.status, json: await res.json() }; };
  /** Цагийг урагшлуулж, 5 минут тутам шалгагчийг ажиллуулна (Vercel cron шиг) */
  e.pass = async (ms, step = 5 * MIN) => { const until = clock.t + ms; while (clock.t < until) { clock.t = Math.min(until, clock.t + step); await e.sweep(); } };
  e.doc = (id) => ffs.read(`consults/${id}`);
  e.live = () => [...g.events.values()].filter((x) => x.status === 'confirmed');
  return e;
}
