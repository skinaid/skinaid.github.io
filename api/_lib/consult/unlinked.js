/**
 * «Онлайн үзлэг» — манайд БҮРТГЭЛГҮЙ орсон онлайн үзлэгүүд: үйлчлүүлэгч төлсөн атлаа урилга, асуумж авахгүй. Модулийг нээхээс өмнө хуучин
 * журмаар, эсвэл хуучирсан хуудаснаас захиалсан байж болно.
 *
 * Шалгагч (sweep.js) сайтын захиалгын хуулбарыг (store.js copies) манай бүртгэлтэй тулгаж, дутууг UB Beauty-ээс батлаад жагсаалтад оруулна.
 * Ажилтан үйлчлүүлэгч рүү залгаж, и-мэйлийг нь асуугаад бүртгэнэ (runner.js adopt), эсвэл «Шийдсэн» гэж хасна.
 *
 * «Туршилт» горимд ажиллахгүй: тэр үед ердийн зочид хуучин журмаар захиалдаг. Ресепшний ӨӨРӨӨ бичсэн захиалга сайтын хуулбаргүй тул энд
 * ОРОХГҮЙ. Баримтад нэр, утас байхгүй.
 */
import { isConsultService } from '../../../assets/js/consult-rules.js';
import { isBookingId } from './ub-consult.js';

const MIN = 60_000;
const DAY = 86_400_000;
/** Захиалга үүссэнээс хойш ийм хугацаанд төлбөр, бүртгэл нь дуусна (UB Beauty цагийг 15 минут барина) */
export const WAIT_MS = 20 * MIN;
/** Анх ажиллахдаа хэр хол буцаж харах вэ */
export const LOOK_BACK_MS = 60 * DAY;
/** Жагсаалтад орсныг UB Beauty-ээс дахин унших завсар (зөөсөн, цуцалсан байж болно); өнгөрсөн ч шийдээгүйг харуулсаар байх хугацаа */
export const REREAD_MS = 30 * MIN;
export const KEEP_MS = 30 * DAY;
/** Нэг ажиллагаанд: хуулбар, UB Beauty-ийн уншилт; баримтад: дугаар */
export const COPIES = 100;
export const READS = 8;
const MAX = 60;
/** Хуулбарт үйлчилгээний дугаар байхгүй (firestore.rules): нэрээр нь шүүгээд UB Beauty-ээс батална */
const ONLINE = /онлайн|online/i;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

export function readUnlinked(data) {
  const d = obj(data);
  return {
    seen: num(d.seen),                          // хуулбарыг энэ цаг хүртэл тулгасан
    todo: list(d.todo).filter(isBookingId),     // UB Beauty-ээс хараахан батлаагүй
    // told = ажилтанд и-мэйлээр мэдэгдсэн (alerts.js)
    list: list(d.list).map(obj).filter((x) => isBookingId(x.id))
      .map((x) => ({ id: x.id, startMs: num(x.startMs), endMs: num(x.endMs), doctor: typeof x.doctor === 'string' ? x.doctor.slice(0, 80) : '', at: num(x.at), told: x.told === true })),
  };
}

/** @param {{ store: any, ub: { read(id: string): Promise<any> }, now?: () => number }} deps */
export function createUnlinked({ store, ub, now = Date.now }) {
  /** Шалгагчийн алхам. Зэрэг ажилтан жагсаалтыг өөрчилсөн бол бичихгүй — дараагийн ажиллагаанд дахин */
  async function run() {
    if ((await store.settings()).mode === 'test') return;
    const { data, stamp } = await store.unlinked();
    const was = readUnlinked(data);
    const t = now();
    const from = was.seen || t - LOOK_BACK_MS;
    const copies = t - WAIT_MS > from ? await store.copies(from, t - WAIT_MS, COPIES) : [];
    const fresh = copies.filter((x) => x.id && ONLINE.test(x.service)).map((x) => x.id);
    const todo = [...new Set([...was.todo, ...fresh])].filter((id) => !was.list.some((x) => x.id === id));
    if (!copies.length && !todo.length && !was.list.length) return;

    const linked = todo.length || was.list.length ? await store.known([...todo, ...was.list.map((x) => x.id)]) : new Set();
    const open = todo.filter((id) => !linked.has(id));
    const kept = was.list.filter((x) => !linked.has(x.id) && x.endMs + KEEP_MS > t);
    const ask = [...open, ...kept.filter((x) => t - x.at >= REREAD_MS).map((x) => x.id)].slice(0, READS);
    const answers = new Map(await Promise.all(ask.map(async (id) => [id, await ub.read(id)])));

    const later = [];
    const failed = [];                          // төгсгөлд нь: байнга алдаа өгдөг нэг нь бусдын ээлжийг эзлэхгүй
    const found = [];
    /** @param {object|null} old жагсаалтад байсан мөр */
    const place = (id, old) => {
      const b = answers.get(id);
      if (!b || b.error) { if (old) found.push(old); else (b ? failed : later).push(id); return; }
      if (!b.found || !isConsultService(b.serviceId) || b.status === 'cancelled' || (!old && b.endMs <= t)) return;
      if (b.status === 'confirmed') found.push({ id, startMs: b.startMs, endMs: b.endMs, doctor: b.doctorName, at: t, told: Boolean(old && old.told) });
      else if (b.endMs > t) later.push(id);     // төлбөр, баталгаа хүлээж буй
    };
    for (const x of kept) place(x.id, x);
    for (const id of open) place(id, null);

    const next = { seen: !copies.length ? was.seen : copies.length < COPIES ? t - WAIT_MS : copies.at(-1).at, todo: [...later, ...failed].slice(-MAX), list: found.slice(-MAX) };
    if (JSON.stringify(next) === JSON.stringify(was)) return;
    try {
      await store.saveUnlinked({ v: 1, ...next }, stamp);
    } catch (e) {
      if (!(e && e.isPrecondition)) throw e;
    }
  }

  /** Уншаад өөрчилнө; зэрэг өөрчлөгдсөн бол дахин. @param {(rows: object[]) => object[]} fn */
  async function change(fn) {
    for (let i = 0; ; i += 1) {
      const { data, stamp } = await store.unlinked();
      const cur = readUnlinked(data);
      const next = fn(cur.list);
      if (JSON.stringify(next) === JSON.stringify(cur.list)) return;
      try {
        await store.saveUnlinked({ v: 1, ...cur, list: next }, stamp);
        return;
      } catch (e) {
        if (!(e && e.isPrecondition) || i >= 3) throw e;
      }
    }
  }

  return {
    run,
    /** Одоогийн жагсаалт, эртнээс нь */
    list: async () => readUnlinked((await store.unlinked()).data).list.sort((a, b) => a.startMs - b.startMs),
    /** Шийдсэн / бүртгэсэн: дахин гарч ирэхгүй (`seen`-ээс өмнөх хуулбарыг дахин уншдаггүй) */
    drop: (ids) => change((rows) => rows.filter((x) => !ids.includes(x.id))),
    tell: (ids, told) => change((rows) => rows.map((x) => (ids.includes(x.id) ? { ...x, told } : x))),
  };
}
