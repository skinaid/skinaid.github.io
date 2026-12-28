/**
 * Admin «Онлайн үзлэг» → «Захиалгууд», «Тохиргоо» (admin-api.js хамгаалалт, нэвтрэлтийг шалгасны ДАРАА дуудна; HTTP-гүй:
 * `{ status, body }` буцаана). Үйлдлүүд:
 *   · settings-get   — тохиргоо, хувилбар (`stamp`), UB Beauty дахь эмч нар, туршилтын холбоос, автомат шалгагчийн сүүлийн ажиллагаа.
 *   · settings-save  — `{ settings, stamp }`: уншсан хувилбар хэвээр бол л хадгална, үгүй бол `conflict`.
 *   · visits         — `{ when: 'ahead'|'past' }`: жагсаалт (и-мэйл, утасгүй).
 *   · visit          — нэг үзлэг: и-мэйл, чагталсан бичвэр, урилга ба хоёр захидлын байдал. УТАСНЫ ДУГААР манай санд байхгүй тул UB Beauty-ээс ТЭР
 *                      ДОР НЬ уншиж харуулна (уншигдахгүй бол хоосон).
 *   · visit-check    — UB Beauty, Google-ийг яг одоо шалгаж, хийх ажил байвал хийнэ (урилга явж болно).
 *   · visit-email    — `{ id, email }`: ресепшн и-мэйлийг засна → шинэ хаягт урилга, хуучинд нь цуцалсан мэдэгдэл.
 *   · visit-resend   — `{ id, to }`: урилгыг дахин илгээнэ (runner.js resend) → `how`, `who`: юуг, хэнд. `to` = цонхонд нэрлэсэн хүмүүс
 *                      (дэлгэрэнгүйн `resendTo`-г буцаана): энэ хооронд өөр болсон бол юу ч илгээхгүй, шинэ дэлгэрэнгүй (`how: 'changed'`).
 */
import { cleanEmail, CONSULT_SERVICE_ID } from '../../../assets/js/consult-rules.js';
import { flagsOf, inviteCurrent, LETTERS, letterView, resendPlan } from './flow.js';
import { cleanSettings, doctorEmail, MAX_MIN_NOTICE_H, NOTICE_LIMITS } from './settings.js';
import { testKey } from './tokens.js';
import { isBookingId } from './ub-consult.js';

export const VISIT_ACTIONS = Object.freeze(['settings-get', 'settings-save', 'visits', 'visit', 'visit-check', 'visit-email', 'visit-resend']);
export const AHEAD_LIMIT = 100;
export const PAST_LIMIT = 50;
/** Туршилтын холбоос: `#`-ийн дараах хэсэг сервер, статистик руу явдаггүй. Хөтчид: assets/js/booking.js */
export const TEST_LINK = 'https://www.skinaid.mn/#onlain-uzleg=';

const STATUS = { not_found: 404, closed: 409, busy: 409, too_many: 429, too_soon: 429 };
const ok = (body) => ({ status: 200, body: { ok: true, ...body } });
const no = (error, more = {}, status = STATUS[error] ?? 400) => ({ status, body: { ok: false, error, ...more } });

/**
 * @param {{ store: any, runner: any, ub: { configured(): boolean, read(id: string): Promise<any>, doctors(serviceId: string): Promise<any> },
 *   tokenKey: string, cronReady: () => boolean, now?: () => number }} deps
 */
export function createVisitsAdmin(deps) {
  const { store, runner, ub, tokenKey } = deps;
  const now = deps.now ?? Date.now;

  /** Жагсаалтын мөр */
  function row(c, settings) {
    return {
      id: c.id, test: c.test, state: c.state, why: c.why, name: `${c.lastName} ${c.firstName}`.trim(), doctor: c.doctorName, startMs: c.startMs, endMs: c.endMs,
      invite: c.inv.state === 'sent' && !inviteCurrent(c, settings, now()) ? 'sending' : c.inv.state, flags: flagsOf(c, settings, now()),
    };
  }
  /** Дэлгэрэнгүй */
  async function detail(c, settings, more = {}) {
    const b = ub.configured() ? await ub.read(c.id) : { error: 'key' };
    return ok({
      visit: {
        ...row(c, settings), email: c.email, doctorEmail: doctorEmail(settings, c.doctorId), phone: b.found ? b.phone : '',
        consent: c.consent, createdAt: c.createdAt, bookedAt: c.bookedAt, cancelledAt: c.cancelledAt, checkedAt: c.ub.at, pay: c.ub.pay, ubError: c.ub.err,
        meet: c.inv.meet, open: c.inv.access === 'open', sentAt: c.inv.sentAt, error: c.inv.err || c.inv.accessErr, fixes: c.fixes, mails: c.mails, mailAt: c.mailAt, purgeAt: c.purgeAt,
        letters: { customer: letterView(c, settings, 'customer', now()), doctor: letterView(c, settings, 'doctor', now()) },
        resendTo: resendPlan(c, settings, now()).who,
      },
      ...more,
    });
  }
  const found = (r) => (!r ? no('not_found') : r.error ? no(r.error) : null);

  async function settingsGet() {
    const [{ settings, stamp }, sweep, list] = await Promise.all([
      store.settingsDoc(), store.sweepInfo(), ub.configured() ? ub.doctors(CONSULT_SERVICE_ID) : { error: 'key' },
    ]);
    // UB Beauty-ийн жагсаалт + хаяг хадгалсан боловч жагсаалтад байхгүй болсон эмч (`gone`) — хаяг нь чимээгүй алга болохгүй
    const live = Array.isArray(list.doctors) ? list.doctors : [];
    const doctors = [
      ...live.map((d) => ({ ...d, email: doctorEmail(settings, d.id), gone: false })),
      ...settings.doctors.filter((d) => !live.some((x) => x.id === d.id)).map((d) => ({ ...d, gone: !list.error })),
    ];
    return ok({
      settings: { mode: settings.mode, minNoticeH: settings.minNoticeH, openMeet: settings.openMeet, notices: settings.notices, updatedAt: settings.updatedAt, by: settings.by },
      stamp, doctors, doctorsError: list.error || '', testLink: tokenKey ? `${TEST_LINK}${testKey(tokenKey)}` : '',
      ready: { ub: ub.configured(), cron: deps.cronReady() },
      sweep: { at: Number.isSafeInteger(sweep.at) ? sweep.at : 0, failed: Number.isSafeInteger(sweep.failed) ? sweep.failed : 0 },
      limits: { minNoticeH: MAX_MIN_NOTICE_H, notice: NOTICE_LIMITS },
    });
  }

  async function settingsSave(body, admin) {
    if (typeof body.stamp !== 'string') return no('bad_request');
    const cur = await store.settingsDoc();
    if (cur.stamp !== body.stamp) return no('conflict', {}, 409);
    const r = cleanSettings(body.settings, cur.settings, { nowMs: now(), by: admin.email });
    if (r.error) return no(r.error, { field: r.field });
    try {
      await store.saveSettings(r.data, cur.stamp);
    } catch (e) {
      if (e && e.isPrecondition) return no('conflict', {}, 409);
      throw e;
    }
    return settingsGet();
  }

  async function visits(body) {
    const settings = await store.settings();
    const past = body.when === 'past';
    const rows = await (past ? store.past(PAST_LIMIT) : store.ahead(AHEAD_LIMIT));
    return ok({ when: past ? 'past' : 'ahead', visits: rows.map((r) => row(r.c, settings)), more: rows.length === (past ? PAST_LIMIT : AHEAD_LIMIT) });
  }

  return {
    /**
     * @param {Record<string, unknown>} body @param {{ email: string }} admin @param {number} startedAt
     * @returns {Promise<{ status: number, body: object }>}
     */
    async handle(body, admin, startedAt) {
      switch (body.action) {
        case 'settings-get':
          return settingsGet();
        case 'settings-save':
          return settingsSave(body, admin);
        case 'visits':
          return visits(body);
        default:
      }
      if (!isBookingId(body.id)) return no('bad_request');
      if (body.action === 'visit') {
        const got = await store.get(body.id);
        return got ? detail(got.c, await store.settings()) : no('not_found');
      }
      let r;
      if (body.action === 'visit-check') r = await runner.advance(body.id, { startedAt, force: true });
      else if (body.action === 'visit-resend') {
        const { to } = body;
        if (to !== undefined && !(Array.isArray(to) && to.length && to.every((who) => typeof who === 'string' && Object.hasOwn(LETTERS, who)))) return no('bad_request');
        r = await runner.resend(body.id, { startedAt, to });
      }
      else {
        const email = cleanEmail(body.email);
        if (!email) return no('bad_email');
        r = await runner.fixEmail(body.id, email, { startedAt, admin: true });
      }
      return found(r) ?? detail(r.c, r.settings, r.how ? { how: r.how, who: r.who } : {});
    },
  };
}
