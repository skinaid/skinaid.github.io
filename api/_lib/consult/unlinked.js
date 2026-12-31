/**
 * «Онлайн үзлэг» — манайд БҮРТГЭЛГҮЙ орсон онлайн үзлэгүүд: үйлчлүүлэгч төлсөн атлаа урилга, асуумж авахгүй. Модулийг нээхээс өмнө хуучин
 * журмаар, эсвэл хуучирсан хуудаснаас захиалсан байж болно.
 *
 * Шалгагч (sweep.js) сайтын захиалгын хуулбарыг (store.js copies) манай бүртгэлтэй тулгаж, дутууг UB Beauty-ээс батлаад жагсаалтад оруулна.
 * Ажилтан үйлчлүүлэгч рүү залгаж, и-мэйлийг нь асуугаад бүртгэнэ (runner.js adopt), эсвэл «Шийдсэн» гэж хасна.
 *
 * Төлсөн хүн чимээгүй алга болохгүй:
 *   · жагсаалтаас ЗӨВХӨН тодорхой хариугаар гарна (мөнгөгүй цуцлагдсан, өөр үйлчилгээ болсон, бүртгэгдсэн). UB Beauty уншигдаагүй, эсвэл «ийм
 *     захиалга алга» гэсэн бол үлдэнэ: түлхүүр түр буруу солигдсон ч байж болно;
 *   · шалгагч зогссон хооронд цаг нь өнгөрсөн, цуцлагдсан ч мөнгө нь эмнэлэгт байгаа (`owed`), төлсөн ч эмнэлэг баталгаажуулаагүй нь ч орно;
 *   · баримт дүүрвэл шинэ хуулбарыг дараа уншина — хуучныг нь хаяхгүй.
 * Хуулбарыг сайтын зочны хөтөч бичдэг тул зохиомол нь ч байж болно: нэг ч удаа батлагдаагүйг UB Beauty «алга» гэвэл хаяна, гэхдээ тэр
 * ажиллагаанд UB Beauty манай түлхүүрээр ажиллаж байгаа нь (sweep.js checkUb) батлагдсан бол л — эс бөгөөс баримт дүүрч, жинхэнийг нь халхална.
 *
 * Захиалга бүр өөрийн дараагийн цагтай (`next`), удаан хүлээснээсээ уншина: төлбөр хүлээж буй, алдаа өгдөг нь бусдын ээлжийг эзлэхгүй.
 *
 * «Туршилт» горимд ажиллахгүй: тэр үед ердийн зочид хуучин журмаар захиалдаг. Ресепшний ӨӨРӨӨ бичсэн захиалга сайтын хуулбаргүй тул энд
 * ОРОХГҮЙ. Баримтад нэр, утас байхгүй.
 *
 * «Туршилт»-ын жагсаалт (`pilot: true` — тусдаа баримт, тусдаа ажил): ЗӨВХӨН «Туршилт» горимд, ижил тулгалтаар хуучин журмаар захиалж төлсөн,
 * ЦАГ НЬ БОЛООГҮЙ үзлэгүүдийг хөтөлнө. Энэ нь шийдэх зүйл БИШ (мэдэгдэл явахгүй, тоонд орохгүй): ажилтан хүсвэл и-мэйлийг нь асууж
 * бүртгээд урилга явуулна (visits-admin.js). UB Beauty-д БАТАЛГААЖСАН, ТӨЛСӨН нь л орно (бүртгэмэгц урилга шууд явах нь). Цуцлагдсан, мөнгөний
 * маргаантай нь шууд гарна — эмнэлэг хуучин журмаараа шийднэ; цаг нь өнгөрснийг PILOT_KEEP_MS хүртэл ажиглана (хойшлуулбал буцаж гарна).
 * Дээрх жагсаалтыг (нээлттэй үеийн үүрэг) огт хөндөхгүй: модулийг нээхэд тэр нь урьдын адил шинээр эхэлнэ.
 */
import { isConsultService } from '../../../assets/js/consult-rules.js';
import { OWED, owed } from './flow.js';
import { isBookingId } from './ub-consult.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Захиалга үүссэнээс хойш ийм хугацаанд төлбөр, бүртгэл нь дуусна (UB Beauty цагийг 15 минут барина) */
export const WAIT_MS = 20 * MIN;
/** Анх ажиллахдаа хэр хол буцаж харах вэ */
export const LOOK_BACK_MS = 60 * DAY;
/** Жагсаалтад орсныг UB Beauty-ээс дахин унших завсар (зөөсөн, цуцалсан байж болно); уншиж чадаагүйг — дараагийн ажиллагаанд */
export const REREAD_MS = 30 * MIN;
const RETRY_MS = 4 * MIN;
/** Өнгөрсөн ч шийдээгүйг харуулсаар байх хугацаа */
export const KEEP_MS = 30 * DAY;
/** Захиалга үүссэнээс хойш: төлөгдөлгүй цуцлагдсанд хожуу төлбөр орж ирж болох хугацаа */
export const LATE_PAY_MS = 3 * HOUR;
/**
 * «Туршилт»-ын жагсаалт: цаг нь дууссан үзлэгийг ийм хугацаанд дахин уншсаар байна — ирээгүй хүний цагийг хойшлуулбал жагсаалтад буцаж гарна
 * (дэлгэцэд цаг нь болоогүй нь л харагдана: visits-admin.js)
 */
export const PILOT_KEEP_MS = 3 * DAY;
/** Нэг ажиллагаанд: хуулбар, UB Beauty-ийн уншилт; баримтад нийт захиалга */
export const COPIES = 100;
export const READS = 20;
export const ROOM = 300;
/** Жагсаалтаас өөрөө бүртгүүлсэн эсэхийг ажиллагаа бүрд тулгах тоо (сангийн уншилт); илүү гарсныг нь ээлжээрээ */
const CHECK = 30;
/** Хуулбарт үйлчилгээний дугаар байхгүй (firestore.rules): нэрээр нь шүүгээд UB Beauty-ээс батална */
const ONLINE = /онлайн|online/i;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v : []).map(obj).filter((x) => isBookingId(x.id));
const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

export function readUnlinked(data) {
  const d = obj(data);
  return {
    since: num(d.since),                        // ажиглаж эхэлсэн цаг: түүнээс ӨМНӨ дууссан үзлэгийг эмнэлэг өөрөө шийдсэн (0 = эхлээгүй)
    seen: num(d.seen),                          // хуулбарыг энэ цаг хүртэл тулгасан
    // UB Beauty-ээс хараахан батлаагүй: at = захиалсан цаг, next = дараа унших цаг
    todo: list(d.todo).map((x) => ({ id: x.id, at: num(x.at), next: num(x.next) })),
    // why = `owed`, told = ажилтанд и-мэйлээр мэдэгдсэн (alerts.js)
    list: list(d.list).map((x) => ({
      id: x.id, startMs: num(x.startMs), endMs: num(x.endMs), doctor: typeof x.doctor === 'string' ? x.doctor.slice(0, 80) : '', why: OWED.includes(x.why) ? x.why : '', told: x.told === true, next: num(x.next),
    })),
  };
}

/** @param {{ store: any, ub: { read(id: string): Promise<any> }, now?: () => number, pilot?: boolean }} deps pilot = «Туршилт»-ын жагсаалт */
export function createUnlinked({ store, ub, now = Date.now, pilot = false }) {
  /** @param {ReturnType<typeof readUnlinked>} was @param {number} t @param {boolean} sure UB Beauty манай түлхүүрээр ажиллаж байгаа нь батлагдсан */
  async function step(was, t, sure) {
    // «Туршилт»-ын жагсаалт: ажиглалт үргэлж «одоо»-гоос (цаг нь болж өнгөрсөн үзлэг хэрэггүй), баримтад эхэлсэн цаг үлдээхгүй
    const since = pilot ? t : was.since || t;
    const from = was.seen || t - LOOK_BACK_MS;
    const limit = Math.min(COPIES, ROOM - was.todo.length - was.list.length);
    const copies = t - WAIT_MS > from && limit > 0 ? await store.copies(from, t - WAIT_MS, limit) : [];
    const had = new Set([...was.todo, ...was.list].map((x) => x.id));
    const todo = [...was.todo];
    for (const x of copies) {
      if (!x.id || had.has(x.id) || !ONLINE.test(x.service)) continue;
      had.add(x.id);
      todo.push({ id: x.id, at: x.at, next: t });
    }
    const listed = was.list.filter((x) => x.endMs + (pilot ? PILOT_KEEP_MS : KEEP_MS) > t);
    const ask = [...todo, ...listed].filter((x) => x.next <= t).sort((a, b) => a.next - b.next).slice(0, READS).map((x) => x.id);
    const check = [...new Set([...ask, ...listed.slice(0, CHECK).map((x) => x.id)])];
    const linked = check.length ? await store.known(check) : new Set();
    const answers = new Map(await Promise.all(ask.filter((id) => !linked.has(id)).map(async (id) => [id, await ub.read(id)])));

    const out = { since: pilot ? 0 : since, seen: !copies.length ? was.seen : copies.length < limit ? t - WAIT_MS : copies.at(-1).at, todo: [], list: [] };
    /** @param {boolean} old жагсаалтад аль хэдийн байгаа мөр */
    const place = (x, old) => {
      if (linked.has(x.id)) return;
      const b = answers.get(x.id);
      const stay = (ms) => { (old ? out.list : out.todo).push({ ...x, next: t + ms }); };
      if (!b) { (old ? out.list : out.todo).push(x); return; }                                  // ээлж нь болоогүй
      if (b.error) { stay(RETRY_MS); return; }
      if (!b.found) { if (old || !sure) stay(REREAD_MS); return; }
      if (!isConsultService(b.serviceId)) return;
      const why = owed(b);
      if (pilot && why) return;                                                                 // мөнгөний маргаантай: эмнэлэг хуучин журмаараа шийднэ
      if (b.status === 'cancelled' && !why) { if (!old && t - x.at < LATE_PAY_MS) stay(REREAD_MS); return; }
      // Төлбөр, баталгаа хүлээж буй. «Туршилт»-д ХОЁУЛАА байж л жагсаалтад орно: бүртгэмэгц урилга шууд явах нь л (амласан нь биелнэ)
      if (b.status !== 'cancelled' && (pilot ? b.status !== 'confirmed' || b.pay !== 'paid' : b.status !== 'confirmed' && b.pay !== 'paid')) {
        if (old || b.endMs > t) stay(t - x.at < HOUR ? RETRY_MS : REREAD_MS);
        return;
      }
      if (pilot ? b.endMs + PILOT_KEEP_MS <= t : !old && b.endMs <= since) return;
      out.list.push({ id: x.id, startMs: b.startMs, endMs: b.endMs, doctor: b.doctorName, why, told: old && x.told && x.why === why, next: t + REREAD_MS });
    };
    for (const x of listed) place(x, true);
    for (const x of todo) place(x, false);
    return out;
  }

  /** Шалгагчийн алхам (`info` = sweep.js-ийн тэмдэглэл). Зэрэг ажилтан жагсаалтыг өөрчилсөн бол бичихгүй — дараагийн ажиллагаанд дахин */
  async function run(info = {}) {
    const { mode } = await store.settings();
    if (pilot && mode !== 'test') return;                                        // хуучирсан баримт үлдэж болно: буцаж «Туршилт» болоход өөрөө цэгцэрнэ
    const { data, stamp } = await store.unlinked(pilot);
    const was = readUnlinked(data);
    // «Туршилт»-ын үед болсон үзлэгүүдийг дараа нээхэд «бүртгэлгүй» гэхгүй: ажиглалт шинээр эхэлнэ
    const next = mode === 'test' && !pilot ? { ...was, since: 0 } : await step(was, now(), info.ub === 'ok');
    if (JSON.stringify(next) === JSON.stringify(was)) return;
    try {
      await store.saveUnlinked({ v: 1, ...next }, stamp, pilot);
    } catch (e) {
      if (!(e && e.isPrecondition)) throw e;
    }
  }

  /** Уншаад өөрчилнө; зэрэг өөрчлөгдсөн бол дахин. @param {(rows: object[]) => object[]} fn @param {(rows: object[]) => object[]} [wait] хүлээгдэж буйд */
  async function change(fn, wait = (rows) => rows) {
    for (let i = 0; ; i += 1) {
      const { data, stamp } = await store.unlinked(pilot);
      const cur = readUnlinked(data);
      const next = fn(cur.list);
      const todo = wait(cur.todo);
      if (JSON.stringify(next) === JSON.stringify(cur.list) && todo.length === cur.todo.length) return;
      try {
        await store.saveUnlinked({ v: 1, ...cur, todo, list: next }, stamp, pilot);
        return;
      } catch (e) {
        if (!(e && e.isPrecondition) || i >= 3) throw e;
      }
    }
  }

  return {
    run,
    /** Одоогийн жагсаалт, эртнээс нь */
    list: async () => readUnlinked((await store.unlinked(pilot)).data).list.sort((a, b) => a.startMs - b.startMs),
    /** Шийдсэн / бүртгэсэн: дахин гарч ирэхгүй (`seen`-ээс өмнөх хуулбарыг дахин уншдаггүй) */
    drop: (ids) => change((rows) => rows.filter((x) => !ids.includes(x.id)), pilot ? (rows) => rows.filter((x) => !ids.includes(x.id)) : undefined),
    /** «Мэдэгдсэн» тэмдэг. @returns {Promise<string[]>} ЭНЭ дуудлага өөрчилсөн нь (өөр ажил түрүүлсэн бол хоосон) */
    async tell(ids, told) {
      let mine = [];
      await change((rows) => {
        mine = rows.filter((x) => ids.includes(x.id) && x.told !== told).map((x) => x.id);
        return rows.map((x) => (mine.includes(x.id) ? { ...x, told } : x));
      });
      return mine;
    },
  };
}
