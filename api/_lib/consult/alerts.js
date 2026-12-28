/**
 * «Онлайн үзлэг» — ажилтанд («Тохиргоо» → «Мэдэгдэл авах хаяг») захидал хэзээ явах вэ. Шалгагч (sweep.js) дуудна; бичвэр = staff-mail.js:
 *   · шийдэх зүйл ШИНЭЭР гармагц (flow.js URGENT, бүртгэлгүй орсон үзлэг — unlinked.js): зүйл бүрийг нэг удаа, нэг ажиллагаанд нэг захидал;
 *   · өглөө MORNING_H цагаас нэг удаа: өнөөдрийн үзлэгүүд, шийдээгүй үлдсэн тоо. Аль нь ч байхгүй өдөр явахгүй.
 * Илгээхийн ӨМНӨ «мэдэгдсэн» гэж тэмдэглэнэ — давтагдахгүй; яваагүй нь тодорхой бол тэмдгийг буцааж, дараагийн ажиллагаанд дахин оролдоно.
 * Google-ийн холболт тасарсан үед захидал явах боломжгүй: админы цэсний тоо, дээд мөр л хэлнэ.
 */
import { alertsOf } from './flow.js';
import { googleCode, GoogleError, notSent } from './google-http.js';
import { staffMail } from './staff-mail.js';

export const MORNING_H = 9;
const LIMIT = 20;
const DAY_LIMIT = 50;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Улаанбаатар = UTC+8, зуны цаггүй */
const ZONE = 8 * HOUR;

/**
 * @param {{ store: any, unlinked: any, google: { getAccessToken(): Promise<string> }, mailer: { send(m: object): Promise<any> }, formsReady: () => boolean,
 *   now?: () => number, log?: (m: string) => void }} deps
 */
export function createStaffAlerts(deps) {
  const { store, unlinked, mailer } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));

  /** @param {() => Promise<any>} undo захидал яваагүй нь тодорхой бол */
  async function post(to, v, undo) {
    try {
      await mailer.send({ to, ...staffMail({ ...v, nowMs: now() }) });
    } catch (e) {
      if (!(e instanceof GoogleError) && !notSent(e)) throw e;
      log(`[consult] ажилтны захидал амжилтгүй (${e instanceof GoogleError ? googleCode(e) : 'internal'})`);
      if (notSent(e)) await undo();
    }
  }

  async function news(settings) {
    const [rows, missing] = await Promise.all([store.alerts(LIMIT, 'news'), unlinked.list()]);
    const items = [];
    const undo = [];
    let broken = null;
    try {
      for (const { c, updateTime } of rows) {
        const codes = alertsOf(c, settings, now()).filter((f) => !c.told.includes(f));
        if (!codes.length) continue;
        try {
          await store.put(c.id, { told: [...c.told, ...codes], news: 0 }, updateTime);
        } catch (e) {
          if (e && (e.isPrecondition || e.isNotFound)) continue;                 // өөр ажил зэрэг өөрчилсөн: дараагийн ажиллагаанд
          throw e;
        }
        undo.push(() => store.putResult(c.id, { told: c.told, news: codes.length }));
        items.push({ startMs: c.startMs, doctor: c.doctorName, codes });
      }
      const fresh = missing.filter((x) => !x.told);
      if (fresh.length) {
        const ids = fresh.map((x) => x.id);
        await unlinked.tell(ids, true);
        undo.push(() => unlinked.tell(ids, false));
        items.push(...fresh.map((x) => ({ startMs: x.startMs, doctor: x.doctor, codes: [x.refund ? 'refund' : x.endMs <= now() ? 'never_invited' : 'unlinked'] })));
      }
    } catch (e) {
      broken = e;                                                                // сан дундаа алдаа өгсөн: тэмдэглэж амжсаныг нь заавал явуулна
    }
    if (items.length) await post(settings.alertEmail, { kind: 'news', items: items.sort((a, b) => a.startMs - b.startMs) }, () => Promise.all(undo.map((f) => f())));
    if (broken) throw broken;
  }

  /** @param {{ day?: number }} info шалгагчийн баримт: `day` = сүүлд явсан өдрийн дугаар */
  async function morning(settings, info) {
    const local = now() + ZONE;
    const day = Math.floor(local / DAY);
    if (info.day === day || local % DAY < MORNING_H * HOUR) return;
    const [today, open, missing] = await Promise.all([store.ahead(DAY_LIMIT, (day + 1) * DAY - ZONE), store.alerts(DAY_LIMIT), unlinked.list()]);
    await store.saveSweep({ day });
    const items = today.filter(({ c }) => c.state === 'booked' && !c.sample).map(({ c }) => ({ startMs: c.startMs, doctor: c.doctorName, form: settings.forms ? c.form.state === 'sent' : null }));
    const left = open.length + missing.length;
    if (items.length || left) await post(settings.alertEmail, { kind: 'day', items, open: left }, () => store.saveSweep({ day: info.day ?? 0 }));
  }

  return {
    async run(info) {
      const settings = { ...(await store.settings()), forms: deps.formsReady() };
      if (!settings.alertEmail) return;
      try {
        await deps.google.getAccessToken();
      } catch (e) {
        if (e instanceof GoogleError) return;                                    // холболт тасарсан: юу ч тэмдэглэхгүй, сэргэмэгц явна
        throw e;
      }
      await news(settings);
      await morning(settings, info);
    },
  };
}
