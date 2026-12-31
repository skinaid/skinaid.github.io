/**
 * «Онлайн үзлэг» — сангийн давхарга (Firestore, серверийн IAM). Баримтууд нь ЗӨВХӨН серверийнх: firestore.rules-ийн «бусад бүх зам:
 * хориотой» дүрэмд хамаарна — хөтчөөс, админы хуудаснаас ШУУД уншигдахгүй (тест: messenger-architecture.test.mjs).
 *
 *   consult_settings/main   — тохиргоо (settings.js)
 *   consult_settings/doctors — эмчийн хуудсанд нэвтэрч БАТАЛГААЖСАН хаягууд (settings.js `ok`)
 *   consult_settings/sweep  — автомат шалгагчийн сүүлийн ажиллагаа (тоо, цаг; хувийн мэдээлэлгүй)
 *   consult_settings/unlinked — манайд бүртгэлгүй орсон онлайн үзлэгүүд (unlinked.js; дугаар, цаг, эмч — нэр, утасгүй)
 *   consults/{захиалгын id} — үзлэг (flow.js readConsult). УТАСНЫ ДУГААР ХАДГАЛАХГҮЙ (эзэмшигчийн шийдвэр 2026-12-03, 12-26).
 *   consult_forms/{ижил id} — асуумжийн хариулт, зургийн жагсаалт (forms.js readFormDoc). Зураг өөрөө = photo-store.js
 *   consult_access_log/{ижил id} — хариулт, зургийг хэн, хэзээ нээсэн
 *
 * Бүх бичлэг нь устсан үзлэгийн оронд `gone` (устгасан цаг) тэмдэгтэй, ХУВИЙН МЭДЭЭЛЭЛГҮЙ баримт хэдэн минут үлдэнэ: зургийн файл,
 * календарийн тэмдэглэлийг нь гүйцээж арилгахад (runner.js finish). Ийм баримтыг `get`, `form` «алга» гэж үзнэ.
 *
 * Үзлэг, тохиргооны бичилт бүр нөхцөлтэй: уншсан хувилбар (`updateTime`) хэвээр бол л, эсвэл баримт байвал л — зэрэг ажиллаж буй
 * хөтчийн хүсэлт, 5 минутын шалгагч, админ бие биеийнхээ өөрчлөлтийг дарахгүй, устгасан баримтыг «сэргээхгүй».
 */
import { deleteWrite, setWrite, transforms } from '../firestore.js';
import { readConsult } from './flow.js';
import { readFormDoc } from './forms.js';
import { account, readSettings } from './settings.js';
import { isBookingId } from './ub-consult.js';

export const SETTINGS_DOC = 'consult_settings/main';
export const DOCTORS_DOC = 'consult_settings/doctors';
export const SWEEP_DOC = 'consult_settings/sweep';
export const UNLINKED_DOC = 'consult_settings/unlinked';
/** «Туршилт»-ын үед: хуучин журмаар захиалсан, гараар бүртгэж болох үзлэгүүд (unlinked.js `pilot`) — дээрхтэй ижил хэлбэр, тусдаа баримт */
export const PILOT_DOC = 'consult_settings/pilot';
/** Сайтын онлайн захиалгын хуулбар (assets/js/booking-record.js, firestore.rules `match /bookings`) — эндээс зөвхөн уншина (`copies`) */
export const BOOKINGS = 'bookings';
export const CONSULTS = 'consults';
export const FORMS = 'consult_forms';
export const ACCESS_LOG = 'consult_access_log';
/** Тохиргоог нэг instance энэ хугацаанд дахин уншихгүй (хөтөч төлөвөө хэдэн секунд тутам асуудаг): өдөрт дээд тал нь 5,760 уншилт */
export const SETTINGS_CACHE_MS = 30_000;

const at = (collection) => (id) => {
  if (!isBookingId(id)) throw new TypeError('consult: буруу захиалгын id');
  return `${collection}/${id}`;
};
const path = at(CONSULTS);
const formPath = at(FORMS);
const logPath = at(ACCESS_LOG);
const toConsult = (d) => ({ c: readConsult(d.id, d.data), updateTime: d.updateTime });
const alive = (d) => Boolean(d) && !d.data.gone;

/** @param {{ fs: any, now?: () => number }} deps */
export function createConsultStore(deps) {
  const { fs } = deps;
  const now = deps.now ?? Date.now;
  let cached = null;   // { at, settings }
  /** Тохиргоо, баталгаажсан хаягууд (`seen`), эмчид илгээсэн нэвтрэх захидлууд (`mailed`) хамт. stamp = тохиргооны хувилбар ('' = хараахан хадгалаагүй) */
  async function load() {
    const docs = await fs.batchGet([SETTINGS_DOC, DOCTORS_DOC]);
    const main = docs.get(SETTINGS_DOC);
    const known = docs.get(DOCTORS_DOC);
    const seen = known ? known.data.seen : [];
    const mailed = (known && Array.isArray(known.data.mailed) ? known.data.mailed : []).filter((m) => m && Number.isSafeInteger(m.at));
    return { settings: readSettings(main && main.data, seen), seen, mailed, stamp: main ? main.updateTime : '' };
  }

  return {
    /** @param {boolean} [fresh] кэшгүй @returns {Promise<ReturnType<typeof readSettings>>} */
    async settings(fresh = false) {
      if (!fresh && cached && now() - cached.at < SETTINGS_CACHE_MS && now() >= cached.at) return cached.settings;
      const at = now();
      cached = { at, settings: (await load()).settings };
      return cached.settings;
    },
    /** Админд: кэшгүй, хувилбартай нь */
    settingsDoc: load,
    /** Эмч энэ хаягаар өөрөө нэвтэрлээ: хаяг зөв нь батлагдсан. @param {string} account settings.js `account` хэлбэрээр */
    async confirmDoctor(account) {
      await fs.commit([setWrite(DOCTORS_DOC, { v: 1 }, { mask: ['v'], transforms: [transforms.appendMissing('seen', [account])] })]);
      cached = null;
    },
    /** Эмчид нэвтрэх захидал илгээснийг тэмдэглэнэ: эмч бүрд сүүлийнх нь (админд харуулах л; зэрэг илгээсэн хоёрын нэгнийх алдагдаж болно) */
    async doctorMailed(id, email) {
      const { mailed } = await load();
      await fs.commit([setWrite(DOCTORS_DOC, { v: 1, mailed: [...mailed.filter((m) => m.id !== id), { id, to: account(email), at: now() }] }, { mask: ['v', 'mailed'] })]);
    },
    /** Уншсан хувилбар хэвээр бол л хадгална (өөр админ энэ хооронд өөрчилсөн бол isPrecondition алдаа) */
    async saveSettings(data, stamp) {
      await fs.commit([setWrite(SETTINGS_DOC, data, stamp ? { updateTime: stamp } : { exists: false })]);
      cached = null;
    },

    async get(id) {
      const doc = await fs.get(path(id));
      return alive(doc) ? toConsult(doc) : null;
    },
    /** Шинэ үзлэг; аль хэдийн байвал isPrecondition алдаа */
    async create(id, data) {
      await fs.commit([setWrite(path(id), { v: 1, ...data }, { exists: false })]);
    },
    /**
     * Зөвхөн өгсөн талбаруудыг, уншсан хувилбар хэвээр бол л бичнэ.
     * @returns {Promise<string>} шинэ хувилбар
     */
    async put(id, fields, updateTime) {
      if (!updateTime) throw new TypeError('consult: хувилбаргүй бичилт');   // хоосон хувилбар = нөхцөлгүй бичилт болох байсан
      const res = await fs.commit([setWrite(path(id), fields, { mask: Object.keys(fields), updateTime })]);
      return (res.writeResults[0] && res.writeResults[0].updateTime) || '';
    },
    /**
     * Урилга / захидлын үр дүн — ЗӨВХӨН тэр талбарын «түрээс»-ийг эзэмшиж буй ажил бичнэ (runner.js), тиймээс хувилбар тулгахгүй: энэ
     * хооронд үйлчлүүлэгч и-мэйлээ зассан байсан ч үр дүн алдагдахгүй. Баримт устсан бол бичихгүй (NOT_FOUND).
     */
    async putResult(id, fields) {
      await fs.commit([setWrite(path(id), fields, { mask: Object.keys(fields), exists: true })]);
    },
    /** Төлөөгүй бүртгэлийг устгана (зураг, урилга хэзээ ч байгаагүй) */
    async remove(id) {
      await fs.commit([deleteWrite(formPath(id)), deleteWrite(logPath(id)), deleteWrite(path(id))]);
    },
    /**
     * Үзлэг, хариулт, нээсэн бүртгэлийг НЭГ бичилтээр, уншсан хувилбар хэвээр бол л (эс бөгөөс isPrecondition алдаа) устгаж, оронд нь
     * арилгах үлдэгдлийн тэмдгийг үлдээнэ. Дундаа тасарвал шалгагч шууд үргэлжлүүлнэ (`nextAt`).
     * @param {string} id @param {{ c: any, updateTime: string, stamp: string }} got `form`-ын хариу
     */
    async bury(id, got) {
      const { inv, form } = got.c;
      const gone = now();
      await fs.commit([
        ...(got.stamp ? [deleteWrite(formPath(id), { updateTime: got.stamp })] : []),
        deleteWrite(logPath(id)),
        setWrite(path(id), { v: 1, gone, left: gone, nextAt: gone, inv: { gen: inv.state === 'cancelled' ? 0 : inv.gen }, form: { used: form.used } }, { updateTime: got.updateTime }),
      ]);
    },
    /** Устсан үзлэгийн тэмдэг. @returns {Promise<{ c: any, updateTime: string, gone: number } | null>} */
    async grave(id) {
      const doc = await fs.get(path(id));
      return doc && doc.data.gone ? { ...toConsult(doc), gone: doc.data.gone } : null;
    },
    /** …үлдэгдэлгүй болсон: тэмдгийг нь арилгана (устгах мөчид нээж байсан хүний бүртгэл хожуу бичигдсэн бол түүнийг ч) */
    async forget(id, updateTime) {
      await fs.commit([deleteWrite(formPath(id)), deleteWrite(logPath(id)), deleteWrite(path(id), { updateTime })]);
    },

    /** Үзлэг ба асуумж нь хамт. @returns {Promise<{ c: any, updateTime: string, doc: any, stamp: string } | null>} stamp '' = асуумж хараахан алга */
    async form(id) {
      const docs = await fs.batchGet([path(id), formPath(id)]);
      const visit = docs.get(path(id));
      const form = docs.get(formPath(id));
      return alive(visit) ? { ...toConsult(visit), doc: readFormDoc(form && form.data), stamp: form ? form.updateTime : '' } : null;
    },
    /**
     * Асуумж ба түүний үзлэг дэх товч байдлыг НЭГ бичилтээр, хоёул уншсан хувилбар хэвээр бол л (өөр таб, шалгагч, админ энэ хооронд
     * өөрчилсөн бол isPrecondition алдаа — аль нь ч бичигдэхгүй).
     * @param {{ updateTime: string, stamp: string }} got @param {object} fields @param {object|null} [visit] үзлэгийн талбарууд
     */
    async putForm(id, got, fields, visit = null) {
      await fs.commit([
        setWrite(formPath(id), { v: 1, ...fields }, { mask: ['v', ...Object.keys(fields)], ...(got.stamp ? { updateTime: got.stamp } : { exists: false }) }),
        ...(visit ? [setWrite(path(id), visit, { mask: Object.keys(visit), updateTime: got.updateTime })] : []),
      ]);
    },
    /**
     * Хариулт, зургийн жагсаалтыг устгаж, үзлэгт тэмдэглэнэ — хоёул уншсан хувилбар хэвээр бол л (эс бөгөөс isPrecondition алдаа)
     */
    async removeForm(id, got, visit) {
      await fs.commit([
        ...(got.stamp ? [deleteWrite(formPath(id), { updateTime: got.stamp })] : []),
        setWrite(path(id), visit, { mask: Object.keys(visit), updateTime: got.updateTime }),
      ]);
    },
    /** Хариултыг нээхийн ӨМНӨ бичнэ. Нэг минутад нэг хүний нэг мөр (хуудсаа дахин ачаалсан нь давхар бичлэг үүсгэхгүй) */
    async logAccess(id, who) {
      const minute = Math.floor(now() / 60_000) * 60_000;
      await fs.commit([setWrite(logPath(id), { v: 1 }, { mask: ['v'], transforms: [transforms.appendMissing('log', [{ at: minute, who }])] })]);
    },
    /** @returns {Promise<{ at: number, who: string }[]>} шинээсээ */
    async accessLog(id, limit) {
      const doc = await fs.get(logPath(id));
      const log = doc && Array.isArray(doc.data.log) ? doc.data.log : [];
      return log.map((x) => ({ at: Number(x && x.at) || 0, who: String((x && x.who) || '') })).sort((a, b) => b.at - a.at).slice(0, limit);
    },

    /** Шалгах цаг нь болсон үзлэгүүд, хамгийн удаан хүлээснээс нь */
    async due(limit) {
      return (await fs.query({ collection: CONSULTS, where: [['nextAt', '<=', now()]], orderBy: [['nextAt', 'asc']], limit })).map((d) => d.id).filter(isBookingId);
    },
    /** Дуусаагүй үзлэгүүд, ойрынхоос нь. `until` = тэр цаг хүртэл дуусахыг л */
    async ahead(limit, until = 0) {
      const where = [['endMs', '>', now()], ...(until ? [['endMs', '<=', until]] : [])];
      return (await fs.query({ collection: CONSULTS, where, orderBy: [['endMs', 'asc']], limit })).filter((d) => isBookingId(d.id)).map(toConsult);
    },
    /** Өнгөрсөн үзлэгүүд, саяхнаас нь. `before` = түүнээс хойш дууссаныг алгасна (дараагийн хуудас) */
    async past(limit, before = now()) {
      return (await fs.query({ collection: CONSULTS, where: [['endMs', '<=', Math.min(before, now())]], orderBy: [['endMs', 'desc']], limit })).filter((d) => isBookingId(d.id)).map(toConsult);
    },
    /** Устгасан үзлэг, асуумжийн файл / тэмдэглэлийг `ms`-ээс удаан арилгаж чадаагүй хэд вэ (дээд тал нь `limit`) */
    async stuck(ms, limit) {
      return (await fs.query({ collection: CONSULTS, where: [['left', '>', 0], ['left', '<=', now() - ms]], orderBy: [['left', 'asc']], limit })).length;
    },
    /** Ажилтны шийдэх зүйлтэй үзлэгүүд, өнгөрсөн, ирэх нь хамт (`news` = и-мэйлээр хараахан мэдэгдээгүй нь). Байхгүй бол нэг уншилт */
    async alerts(limit, field = 'alert') {
      return (await fs.query({ collection: CONSULTS, where: [[field, '>', 0]], orderBy: [[field, 'desc']], limit })).filter((d) => isBookingId(d.id)).map(toConsult);
    },
    /**
     * Шалгалт нь алдаатай дууссан үзлэгийг хойшлуулна: эхний хоёр удаа `soon`, цаашид `late`. Дараагийн амжилттай шалгалт тоог тэглэнэ
     * (runner.js). Баримт устсан бол орхино.
     */
    async park(id, soon, late) {
      const doc = await fs.get(path(id));
      if (!doc) return;
      const fails = (Number.isSafeInteger(doc.data.fails) ? doc.data.fails : 0) + 1;
      try {
        await fs.commit([setWrite(path(id), { fails, nextAt: now() + (fails <= 2 ? soon : late) }, { mask: ['fails', 'nextAt'], exists: true })]);
      } catch (e) {
        if (!(e && e.isNotFound)) throw e;
      }
    },

    async sweepInfo() {
      const doc = await fs.get(SWEEP_DOC);
      return (doc && doc.data) || {};
    },
    /** Өглөөний захидлын өдрийг НЭГ ажил л авна (Vercel нэг товлолыг хоёр удаа илгээж болно). @returns {Promise<boolean>} энэ ажил авсан уу */
    async takeDay(day) {
      for (let i = 0; ; i += 1) {
        const doc = await fs.get(SWEEP_DOC);
        if (doc && doc.data.day === day) return false;
        try {
          await fs.commit([setWrite(SWEEP_DOC, { day }, { mask: ['day'], ...(doc ? { updateTime: doc.updateTime } : { exists: false }) })]);
          return true;
        } catch (e) {
          if (!(e && e.isPrecondition) || i >= 3) throw e;
        }
      }
    },
    /** Өгсөн талбаруудыг л бичнэ: ажиллагаа дундаа тасарсан ч бусад нь хэвээр */
    async saveSweep(data) {
      await fs.commit([setWrite(SWEEP_DOC, data, { mask: Object.keys(data) })]);
    },

    /**
     * Энэ хугацаанд сайтаар орсон онлайн захиалгын хуулбарууд, эртнээс нь (unlinked.js). `after` өөрөө орохгүй, `until` орно. Ижил цуглуулгад
     * сайтын холбоо барих маягт (нэр, утастай) мөн байдаг: тэр талбаруудыг УНШИХГҮЙ (`select`)
     */
    async copies(after, until, limit) {
      const rows = await fs.query({
        collection: BOOKINGS, where: [['createdAt', '>', new Date(after)], ['createdAt', '<=', new Date(until)]], orderBy: [['createdAt', 'asc']], limit,
        select: ['source', 'ubId', 'service', 'createdAt'],
      });
      // Сангийн цаг микросекундтэй: +1 мс — эс бөгөөс сүүлчийн баримт дараагийн удаа дахин орж ирнэ
      return rows.map(({ data: d }) => ({ at: d.createdAt.getTime() + 1, id: d.source === 'ub' && isBookingId(d.ubId) ? d.ubId : '', service: String(d.service ?? '') }));
    },
    /** Эдгээр захиалгаас манайд бүртгэлтэй (устсаныг оруулаад) нь */
    async known(ids) {
      const docs = await fs.batchGet(ids.map(path));
      return new Set(ids.filter((id) => docs.get(path(id))));
    },
    /** @param {boolean} [pilot] «Туршилт»-ын жагсаалт (PILOT_DOC) @returns {Promise<{ data: object, stamp: string }>} */
    async unlinked(pilot = false) {
      const doc = await fs.get(pilot ? PILOT_DOC : UNLINKED_DOC);
      return { data: (doc && doc.data) || {}, stamp: doc ? doc.updateTime : '' };
    },
    /** Уншсан хувилбар хэвээр бол л (шалгагч, админ зэрэг өөрчлөхөд) */
    async saveUnlinked(data, stamp, pilot = false) {
      await fs.commit([setWrite(pilot ? PILOT_DOC : UNLINKED_DOC, data, stamp ? { updateTime: stamp } : { exists: false })]);
    },
  };
}
