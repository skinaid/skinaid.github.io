/**
 * «Онлайн үзлэг» — сангийн давхарга (Firestore, серверийн IAM). Баримтууд нь ЗӨВХӨН серверийнх: firestore.rules-ийн «бусад бүх зам:
 * хориотой» дүрэмд хамаарна — хөтчөөс, админы хуудаснаас ШУУД уншигдахгүй (тест: messenger-architecture.test.mjs).
 *
 *   consult_settings/main   — тохиргоо (settings.js)
 *   consult_settings/sweep  — автомат шалгагчийн сүүлийн ажиллагаа (тоо, цаг; хувийн мэдээлэлгүй)
 *   consults/{захиалгын id} — үзлэг (flow.js readConsult). УТАСНЫ ДУГААР ХАДГАЛАХГҮЙ (эзэмшигчийн шийдвэр 2026-12-03, 12-26).
 *
 * Үзлэг, тохиргооны бичилт бүр нөхцөлтэй: уншсан хувилбар (`updateTime`) хэвээр бол л, эсвэл баримт байвал л — зэрэг ажиллаж буй
 * хөтчийн хүсэлт, 5 минутын шалгагч, админ бие биеийнхээ өөрчлөлтийг дарахгүй, устгасан баримтыг «сэргээхгүй».
 */
import { deleteWrite, setWrite } from '../firestore.js';
import { readConsult } from './flow.js';
import { readSettings } from './settings.js';
import { isBookingId } from './ub-consult.js';

export const SETTINGS_DOC = 'consult_settings/main';
export const SWEEP_DOC = 'consult_settings/sweep';
export const CONSULTS = 'consults';
/** Тохиргоог нэг instance энэ хугацаанд дахин уншихгүй (хөтөч төлөвөө хэдэн секунд тутам асуудаг) */
export const SETTINGS_CACHE_MS = 15_000;

const path = (id) => {
  if (!isBookingId(id)) throw new TypeError('consult: буруу захиалгын id');
  return `${CONSULTS}/${id}`;
};
const toConsult = (d) => ({ c: readConsult(d.id, d.data), updateTime: d.updateTime });

/** @param {{ fs: any, now?: () => number }} deps */
export function createConsultStore(deps) {
  const { fs } = deps;
  const now = deps.now ?? Date.now;
  let cached = null;   // { at, settings }

  return {
    /** @param {boolean} [fresh] кэшгүй @returns {Promise<ReturnType<typeof readSettings>>} */
    async settings(fresh = false) {
      if (!fresh && cached && now() - cached.at < SETTINGS_CACHE_MS && now() >= cached.at) return cached.settings;
      const at = now();
      const doc = await fs.get(SETTINGS_DOC);
      cached = { at, settings: readSettings(doc && doc.data) };
      return cached.settings;
    },
    /** Админд: кэшгүй, хувилбартай нь ('' = хараахан хадгалаагүй) */
    async settingsDoc() {
      const doc = await fs.get(SETTINGS_DOC);
      return { settings: readSettings(doc && doc.data), stamp: doc ? doc.updateTime : '' };
    },
    /** Уншсан хувилбар хэвээр бол л хадгална (өөр админ энэ хооронд өөрчилсөн бол isPrecondition алдаа) */
    async saveSettings(data, stamp) {
      await fs.commit([setWrite(SETTINGS_DOC, data, stamp ? { updateTime: stamp } : { exists: false })]);
      cached = null;
    },

    async get(id) {
      const doc = await fs.get(path(id));
      return doc ? toConsult(doc) : null;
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
     * Урилгын үр дүн — ЗӨВХӨН «түрээс» эзэмшиж буй ажил бичнэ (runner.js), тиймээс хувилбар тулгахгүй: энэ хооронд үйлчлүүлэгч и-мэйлээ
     * зассан байсан ч үр дүн алдагдахгүй. Баримт устсан бол бичихгүй (NOT_FOUND).
     */
    async putInvite(id, inv, extra = {}) {
      const fields = { inv, ...extra };
      await fs.commit([setWrite(path(id), fields, { mask: Object.keys(fields), exists: true })]);
    },
    async remove(id) {
      await fs.commit([deleteWrite(path(id))]);
    },

    /** Шалгах цаг нь болсон үзлэгүүд, хамгийн удаан хүлээснээс нь */
    async due(limit) {
      return (await fs.query({ collection: CONSULTS, where: [['nextAt', '<=', now()]], orderBy: [['nextAt', 'asc']], limit })).map((d) => d.id).filter(isBookingId);
    },
    /** Дуусаагүй үзлэгүүд, ойрынхоос нь */
    async ahead(limit) {
      return (await fs.query({ collection: CONSULTS, where: [['endMs', '>', now()]], orderBy: [['endMs', 'asc']], limit })).filter((d) => isBookingId(d.id)).map(toConsult);
    },
    /** Өнгөрсөн үзлэгүүд, саяхнаас нь */
    async past(limit) {
      return (await fs.query({ collection: CONSULTS, where: [['endMs', '<=', now()]], orderBy: [['endMs', 'desc']], limit })).filter((d) => isBookingId(d.id)).map(toConsult);
    },
    /** Дараагийн шалгалтыг урагшлуулна / хойшлуулна (бусад талбарт хүрэхгүй). Баримт устсан бол орхино. */
    async touch(id, nextAt) {
      try {
        await fs.commit([setWrite(path(id), { nextAt }, { mask: ['nextAt'], exists: true })]);
      } catch (e) {
        if (!(e && e.isNotFound)) throw e;
      }
    },

    async sweepInfo() {
      const doc = await fs.get(SWEEP_DOC);
      return (doc && doc.data) || {};
    },
    async saveSweep(data) {
      await fs.commit([setWrite(SWEEP_DOC, data)]);
    },
  };
}
