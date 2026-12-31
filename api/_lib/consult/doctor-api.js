/**
 * Эмчийн хуудас (/admin/online, admin/online.js) — POST https://www.skinaid.mn/api/consult-doctor. Хариулт, зураг гарах ЦОРЫН
 * ГАНЦ хаяг. Origin → Content-Type → Firebase ID token (admin-auth.js: Google-ээр нэвтэрсэн, баталгаажсан и-мэйл) → бие → үйлдэл.
 *
 * Хэн юу харах вэ:
 *   · эмч   — «Тохиргоо»-нд хаяг нь бүртгэгдсэн Google хаяг: ЗӨВХӨН өөрт нь товлогдсон үзлэг. Эмч солигдвол өмнөх эмч харахаа болино.
 *             Анх нэвтрэхэд нь хаяг баталгаажна (settings.js `ok`): тэр хүртэл урилга, мэдэгдэл очихгүй.
 *   · админ — ADMIN_EMAILS (firestore.rules-тэй ижил): бүгд.
 * Эрхгүй үзлэгийг «алга»-тай ижил хариулна. Хариултыг нээх бүрийг ӨМНӨ нь бүртгэнэ (store.js logAccess): бүртгэж чадахгүй бол гаргахгүй.
 *
 * Үйлдлүүд `{ action, … }`:
 *   · list  — үзлэгүүд (эрүүл мэндийн мэдээлэлгүй); `{ before }`: түүнээс өмнө дууссан дараагийн хэсэг (`next`-ийг буцааж өгнө)
 *   · visit — `{ id }`: үзлэгт орох хүн, хариулт, зургийн жагсаалт; админд: сүүлд нээсэн хүмүүс
 *   · photo — `{ id, photo }`: зургийн файл (image/jpeg). Нийтийн холбоос үүсгэхгүй
 *   · ask   — `{ id, note }`: үйлчлүүлэгчээс зургийг дахин хүснэ → захидал (тайлбар нь захидалд биш, хуудсанд нь харагдана)
 *   · done  — `{ id, on }`: «Үзлэг хийсэн» тэмдэглэгээ
 * Лог = тогтмол мессеж + код.
 */
import { ADMIN_EMAILS, AuthError, createTokenVerifier } from '../admin-auth.js';
import { canAsk, letterState, willRepeat } from './flow.js';
import { ASK_NOTE_MAX, asked, canFinish, held, hushed } from './forms.js';
import { conflict, fail, isType, jpeg, json, kindOf, readJson, SITE_ORIGIN } from './http.js';
import { account, doctorEmail } from './settings.js';
import { isBookingId } from './ub-consult.js';

export const DOCTOR_MAX_BODY = 4096;
export const DOCTOR_LIST_LIMIT = 150;
const LOG_ROWS = 10;
const TRIES = 3;
/** Эрхийн алдаа (401 биш 403): нэвтэрсэн ч бүртгэлгүй */
const FORBIDDEN = new Set(['not_admin', 'email_not_verified', 'bad_provider']);

/** Үзлэгт орох хүн: цаг захиалсан хүн биш бол (хүүхэд нь г.м.) нэртэй нь */
const patientOf = (a) => ({ name: a.who === 'other' ? String(a.whoName ?? '') : '', age: Number.isInteger(a.age) ? a.age : null, sex: a.sex === 'female' || a.sex === 'male' ? a.sex : '' });
/** Тайлбар: удирдах, үл харагдах тэмдэгтгүй, мөрөө хадгална */
const cleanNote = (v) => (typeof v === 'string' ? v : '').normalize('NFC').replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\p{Cs}]/gu, '')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]/g, ' ').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();

/**
 * @param {{ store: any, runner: { advance(id: string, o?: object): Promise<any> }, photos: { get(id: string, file: string): Promise<Buffer|null> },
 *   ready: () => boolean, verifyIdToken?: (token: unknown) => Promise<{ email: string }>, fetchImpl?: typeof fetch, now?: () => number, log?: (m: string) => void,
 *   origin?: string }} deps
 */
export function createDoctorHandler(deps) {
  const { store, runner, photos } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));
  const origin = deps.origin ?? SITE_ORIGIN;
  const isAdmin = (email) => ADMIN_EMAILS.includes(email);
  /** Тохиргоонд энэ хаягаар бичигдсэн эмч нар */
  const rowsFor = (settings, email) => settings.doctors.filter((d) => d.email && account(d.email) === account(email));
  const verify = deps.verifyIdToken ?? createTokenVerifier({ now, fetchImpl: deps.fetchImpl, allow: async (email) => isAdmin(email) || rowsFor(await store.settings(), email).length > 0 });

  /** Энэ хүн энэ үзлэгийг харж болох уу */
  function mine(who, settings, c) {
    const doctor = doctorEmail(settings, c.doctorId);
    return who.admin || Boolean(doctor && !c.sample && account(doctor) === account(who.email));
  }

  const row = (c) => ({
    id: c.id, state: c.state, name: `${c.lastName} ${c.firstName}`.trim(), startMs: c.startMs, endMs: c.endMs, doctor: c.doctorName, meet: c.inv.meet, sample: c.sample, doneAt: c.doneAt,
    quiet: hushed(c.form), noForm: c.form.off,
    form: c.form.state === 'sent' ? {
      at: c.form.at, photos: c.form.photos, urgent: c.form.urgent, asked: asked(c.form), other: c.form.other, child: c.form.child, oldLink: c.form.via > 0 && c.form.via < c.form.ver,
    } : null,
  });

  async function list(who, body) {
    const before = Number.isSafeInteger(body.before) && body.before > 0 ? body.before : 0;
    const [settings, ahead, past] = await Promise.all([store.settings(), before ? [] : store.ahead(DOCTOR_LIST_LIMIT), store.past(DOCTOR_LIST_LIMIT, before || undefined)]);
    const show = (rows) => rows.map((r) => r.c).filter((c) => held(c) && mine(who, settings, c)).map(row);
    const last = past.length === DOCTOR_LIST_LIMIT ? past.at(-1).c.endMs : 0;
    return json({ ok: true, who: { email: who.email, admin: who.admin }, ahead: show(ahead), past: show(past), next: last === before ? 0 : last });
  }

  /** Эрхтэй үзлэг; үгүй бол null */
  async function find(who, id) {
    if (!isBookingId(id)) return null;
    const [settings, got] = await Promise.all([store.settings(), store.form(id)]);
    return got && mine(who, settings, got.c) ? got : null;
  }

  /** Зураг дахин хүссэн захидал: sent · sending · unsure (очсон эсэх тодорхойгүй) · waiting (хараахан яваагүй) · '' (туршилтын үзлэгт захидалгүй) */
  function askMail(c) {
    const l = c.notePhotos;
    if (c.sample) return '';
    if (l.at < c.form.ask) return 'waiting';
    return willRepeat(l, now()) ? 'sending' : letterState(l, now());
  }

  async function detail(who, { c, doc }) {
    const sent = c.form.state === 'sent';
    if (sent) await store.logAccess(c.id, who.email);
    return json({
      ok: true,
      visit: {
        ...row(c), sentAt: doc.sentAt, patient: sent ? patientOf(doc.answers) : null, rows: sent ? doc.rows : [],
        photos: sent ? doc.photos.filter((p) => p.round > 0).map(({ id, kind, at, round }) => ({ id, kind, at, round })) : [],
        ask: c.form.ask ? { at: c.form.ask, note: doc.ask.note, open: asked(c.form), mail: askMail(c) } : null,
        can: { ask: canAsk(c, doc, now()), done: canFinish(c, now()) },
        ...(who.admin ? { log: await store.accessLog(c.id, LOG_ROWS) } : {}),
      },
    });
  }

  async function photo(who, body) {
    const got = await find(who, body.id);
    const p = got && got.doc.photos.find((x) => x.round > 0 && x.id === body.photo);
    if (!p) return fail(404, 'not_found');
    const bytes = await photos.get(body.id, p.file);
    return bytes ? jpeg(bytes) : fail(404, 'photo_gone');
  }

  /** Уншаад өөрчилнө; энэ хооронд өөр ажил өөрчилсөн бол шинээр уншина */
  async function change(who, id, run) {
    for (let i = 0; i < TRIES; i += 1) {
      const got = await find(who, id);
      if (!got) return fail(404, 'not_found');
      try {
        const no = await run(got);
        if (no) return no;
        const after = await find(who, id);
        return after ? await detail(who, after) : fail(404, 'not_found');
      } catch (e) {
        if (!conflict(e)) throw e;
      }
    }
    return fail(503, 'busy');
  }

  async function ask(who, body, startedAt) {
    const note = cleanNote(body.note);
    if (note.length > ASK_NOTE_MAX) return fail(400, 'too_long');
    return change(who, body.id, async (got) => {
      const t = now();
      if (!canAsk(got.c, got.doc, t)) return fail(409, 'closed');
      await store.putForm(body.id, got, { ask: { at: t, note, by: who.email } }, { form: { ...got.c.form, ask: t }, nextAt: got.c.sample ? got.c.nextAt : t });
      // Захидлыг шууд явуулна; амжилтгүй бол 5 минутын шалгагч үргэлжлүүлнэ
      await runner.advance(body.id, { startedAt }).catch((e) => log(`[consult] эмч: захидал хойшлогдлоо (${kindOf(e)})`));
      return null;
    });
  }

  const done = (who, body) => change(who, body.id, async (got) => {
    // Цуцлагдсан захиалгын «хийсэн» тэмдгийг авбал хариулт нь эрт устах байсан (forms.js held)
    if (body.on === false ? got.c.state !== 'booked' : !canFinish(got.c, now())) return fail(409, 'closed');
    await store.put(body.id, { doneAt: body.on === false ? 0 : got.c.doneAt || now() }, got.updateTime);
    return null;
  });

  return async function POST(request) {
    const startedAt = now();
    if ((request.headers.get('origin') ?? '') !== origin) return fail(403, 'origin');
    if (!isType(request, 'application/json')) return fail(415, 'content_type');
    if (!deps.ready()) return fail(503, 'not_ready');
    const m = /^Bearer ([A-Za-z0-9._-]+)$/.exec(request.headers.get('authorization') ?? '');
    try {
      let who;
      try {
        const { email } = await verify(m ? m[1] : '');
        who = { email, admin: isAdmin(email) };
        if (rowsFor(await store.settings(), email).some((d) => !d.ok)) await store.confirmDoctor(account(email));
      } catch (e) {
        if (!(e instanceof AuthError)) throw e;
        if (e.code === 'certs_unavailable') return fail(503, 'auth_unavailable');      // манай тал: «эрхгүй» гэж хэлэхгүй
        log(`[consult] эмч: нэвтрэлт татгалзсан (${e.code})`);
        return FORBIDDEN.has(e.code) ? fail(403, 'forbidden') : fail(401, 'unauthorized');
      }
      const { body, refused } = await readJson(request, DOCTOR_MAX_BODY);
      if (refused) return refused;
      switch (body.action) {
        case 'list':
          return await list(who, body);
        case 'visit': {
          const got = await find(who, body.id);
          return got ? await detail(who, got) : fail(404, 'not_found');
        }
        case 'photo':
          return await photo(who, body);
        case 'ask':
          return await ask(who, body, startedAt);
        case 'done':
          return await done(who, body);
        default:
          return fail(400, 'bad_request');
      }
    } catch (e) {
      log(`[consult] эмч: хүсэлт амжилтгүй (${kindOf(e)})`);
      return fail(500, 'server_error');
    }
  };
}
