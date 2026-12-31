/**
 * «Онлайн үзлэг» — ажилтанд («Тохиргоо» → «Мэдэгдэл авах хаяг») захидал хэзээ явах вэ. Шалгагч (sweep.js) дуудна; бичвэр = staff-mail.js:
 *   · шийдэх зүйл ШИНЭЭР гармагц (flow.js URGENT, бүртгэлгүй орсон үзлэг — unlinked.js): зүйл бүрийг нэг удаа, нэг ажиллагаанд нэг захидал;
 *   · өглөө MORNING_H цагаас нэг удаа: өнөөдрийн үзлэгүүд, шийдээгүй үлдсэн тоо. Аль нь ч байхгүй өдөр явахгүй.
 * Илгээхийн ӨМНӨ «мэдэгдсэн» гэж тэмдэглэнэ: нэг товлол хоёр удаа ажилласан ч нэг захидал. Төлсөн хүний тухай мэдээ нэг алдаанаас болж
 * алга болох ёсгүй тул:
 *   · тэмдгийн бичилтийн хариу тасарсан → дахин уншиж шалгана (`mark`);
 *   · Google татгалзсан (яваагүй нь тодорхой) → тэмдгийг буцааж, дараагийн ажиллагаанд, цаашид PAUSE_MS завсартай дахин оролдоно;
 *   · хариу ирээгүй (явсан байж болно) → буцаагаад НЭГ удаа давтана: ажилтанд давхар очих нь огт очоогүйгээс дээр.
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
/** Google хоёр ба түүнээс олон дараалан татгалзвал завсар: тэмдэглэж, буцаах бүр сангийн бичилт */
export const PAUSE_MS = 30 * 60_000;
const num = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
/** Сүүлийн илгээлтийн байдал, шалгагчийн баримтад (`mail`): дараалан татгалзсан тоо, дараагийн оролдлого, өмнөх нь очсон эсэх тодорхойгүй */
const mailState = (v) => ({ fails: num(v && v.fails), next: num(v && v.next), unsure: num(v && v.unsure) });

/**
 * @param {{ store: any, unlinked: any, google: { getAccessToken(): Promise<string> }, mailer: { send(m: object): Promise<any> }, formsReady: () => boolean,
 *   now?: () => number, log?: (m: string) => void }} deps
 */
export function createStaffAlerts(deps) {
  const { store, unlinked, mailer } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((m) => console.warn(m));

  /**
   * «Мэдэгдсэн» тэмдэг. Бичилт нь орсон эсэх тодорхойгүй бол (хариу тасарсан) дахин уншина; тэр нь ч болохгүй бол орсон гэж үзнэ.
   * @param {() => Promise<any>} write false = өөр ажил аль хэдийн тэмдэглэсэн @param {() => Promise<boolean>} written тэмдэг нь одоо байна уу
   * @returns {Promise<boolean>} энэ ажил захидалдаа оруулах уу
   */
  async function mark(write, written) {
    try {
      return (await write()) !== false;
    } catch (e) {
      if (e && (e.isPrecondition || e.isNotFound)) return false;                 // өөр ажил зэрэг өөрчилсөн: дараагийн ажиллагаанд
      if (!(e && e.isTransient)) throw e;                                        // эрх, өдрийн хязгаар: бичигдээгүй нь тодорхой
      return written().catch(() => true);
    }
  }

  /**
   * @param {{ mail: ReturnType<typeof mailState> }} run энэ ажиллагааны байдал @param {(() => Promise<any>)[]} undo тэмдгүүдийг буцаах
   * @returns {Promise<boolean>} явсан; хоёр дахь удаагаа тодорхойгүй бол явсан гэж үзнэ
   */
  async function post(run, to, v, undo) {
    const was = run.mail;
    run.mail = mailState();
    let sent = true;
    try {
      await mailer.send({ to, ...staffMail({ ...v, nowMs: now() }) });
    } catch (e) {
      const unsure = e instanceof GoogleError && !notSent(e);
      log(`[consult] ажилтны захидал амжилтгүй (${e instanceof GoogleError ? googleCode(e) : 'internal'})`);
      sent = unsure && was.unsure > 0;
      if (!sent) {
        run.mail = unsure ? { ...was, unsure: 1 } : { ...was, fails: was.fails + 1, next: was.fails ? now() + PAUSE_MS : 0 };
        await Promise.allSettled(undo.map((f) => f().catch(f)));
      }
    }
    if (JSON.stringify(run.mail) !== JSON.stringify(was)) await store.saveSweep({ mail: run.mail });
    return sent;
  }

  /** @returns {Promise<boolean>} гацсан зүйлгүй: өглөөний захидлыг ч явуулж болно */
  async function news(run, settings) {
    const [rows, missing] = await Promise.all([store.alerts(LIMIT, 'news'), unlinked.list()]);
    const items = [];
    const undo = [];
    let broken = null;
    try {
      for (const { c, updateTime } of rows) {
        const codes = alertsOf(c, settings, now()).filter((f) => !c.told.includes(f));
        const written = async () => { const got = await store.get(c.id); return Boolean(got) && codes.every((f) => got.c.told.includes(f)); };
        if (!codes.length || !(await mark(() => store.put(c.id, { told: [...c.told, ...codes], news: 0 }, updateTime), written))) continue;
        undo.push(() => store.putResult(c.id, { told: c.told, news: codes.length }));
        items.push({ startMs: c.startMs, doctor: c.doctorName, codes });
      }
      let ids = missing.filter((x) => !x.told).map((x) => x.id);
      const tell = async () => { ids = await unlinked.tell(ids, true); return ids.length > 0; };
      const written = async () => { ids = (await unlinked.list()).filter((x) => x.told && ids.includes(x.id)).map((x) => x.id); return ids.length > 0; };
      if (ids.length && await mark(tell, written)) {
        undo.push(() => unlinked.tell(ids, false));
        items.push(...missing.filter((x) => ids.includes(x.id)).map((x) => ({
          startMs: x.startMs, doctor: x.doctor, codes: [x.why || (x.endMs <= now() ? 'never_invited' : 'unlinked')],
        })));
      }
    } catch (e) {
      broken = e;                                                                // сан дундаа алдаа өгсөн: тэмдэглэж амжсаныг нь заавал явуулна
    }
    const sent = !items.length || await post(run, settings.alertEmail, { kind: 'news', items: items.sort((a, b) => a.startMs - b.startMs) }, undo);
    if (broken) throw broken;
    return sent;
  }

  /** @param {{ day?: number }} info шалгагчийн баримт: `day` = сүүлд явсан өдрийн дугаар */
  async function morning(run, settings, info) {
    const local = now() + ZONE;
    const day = Math.floor(local / DAY);
    if (info.day === day || local % DAY < MORNING_H * HOUR) return;
    const [today, open, missing] = await Promise.all([store.ahead(DAY_LIMIT, (day + 1) * DAY - ZONE), store.alerts(DAY_LIMIT), unlinked.list()]);
    if (!(await mark(() => store.takeDay(day), async () => (await store.sweepInfo()).day === day))) return;
    const items = today.filter(({ c }) => c.state === 'booked' && !c.sample).map(({ c }) => ({ startMs: c.startMs, doctor: c.doctorName, form: settings.forms && !c.form.off ? c.form.state === 'sent' : null }));
    const left = open.length + missing.length;
    if (items.length || left) await post(run, settings.alertEmail, { kind: 'day', items, open: left }, [() => store.saveSweep({ day: num(info.day) })]);
  }

  return {
    /** @param {{ day?: number, mail?: object }} info шалгагчийн баримт */
    async run(info) {
      const settings = { ...(await store.settings()), forms: deps.formsReady() };
      const run = { mail: mailState(info.mail) };
      if (!settings.alertEmail || run.mail.next > now()) return;
      try {
        await deps.google.getAccessToken();
      } catch (e) {
        if (e instanceof GoogleError) return;                                    // холболт тасарсан: юу ч тэмдэглэхгүй, сэргэмэгц явна
        throw e;
      }
      if (await news(run, settings)) await morning(run, settings, info);
    },
  };
}
