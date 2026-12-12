/* ==========================================================================
   SKIN AID — booking-record.js (ES module, цэвэр: DOM, сүлжээ, Firebase байхгүй)
   Сайтын онлайн (UB Beauty) захиалгын ХУУЛБАР — admin «Захиалга»-д мөр болж харагдах Firestore баримтын хэлбэр
   (`bookings/ub_<UB Beauty-ийн захиалгын дугаар>`). backend.js бичнэ, booking.js амжилттай захиалгын дараа дуудна.

   Нууцлал: энд үйлчлүүлэгчийн нэр, утас, тэмдэглэл ХЭЗЭЭ Ч орохгүй (эзэмшигчийн шийдвэр 2026-12-03). Тэдгээрийг admin
   нэвтэрсэн үедээ серверээр дамжуулж UB Beauty-ээс тухайн мөчид уншина (api/admin-bookings.js) — хадгалагдахгүй.
   Талбарууд firestore.rules → `match /bookings/{id}`-ийн хоёр дахь `allow create`-тэй ЯГ таарна
   (tools/test/web-booking-record.test.mjs хоёуланг тулгана).
   ========================================================================== */

/** Баримтын бүх талбар (createdAt-ийг backend.js serverTimestamp()-аар нэмнэ) */
export const UB_RECORD_KEYS = Object.freeze(['source', 'status', 'ubId', 'service', 'date', 'time', 'doctor', 'createdAt']);
export const UB_RECORD_PREFIX = 'ub_';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^\d{2}:\d{2}$/;
const oneLine = (v, max) => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * UB Beauty-ийн захиалгын хариунаас admin-д харагдах хуулбар. Зөвхөн доорх 5 талбарыг уншина — өөр юу ч дамжсан ч
 * (нэр, утас, тэмдэглэл) баримтад орохгүй. Дугаар, огноо, цаг буруу бол null (бичихгүй).
 * @param {{ id?: unknown, service?: unknown, date?: unknown, time?: unknown, doctor?: unknown }} d
 * @returns {{ id: string, data: { source: 'ub', status: 'new', ubId: string, service: string, date: string, time: string, doctor: string } } | null}
 */
export function ubRecord(d) {
  const o = d && typeof d === 'object' ? d : {};
  const ubId = (typeof o.id === 'string' ? o.id : '').trim().toLowerCase();
  const service = oneLine(o.service, 120);
  const date = typeof o.date === 'string' ? o.date : '';
  const time = typeof o.time === 'string' ? o.time : '';
  if (!UUID_RE.test(ubId) || !service || !YMD_RE.test(date) || !HM_RE.test(time)) return null;
  return {
    id: UB_RECORD_PREFIX + ubId,
    // status 'new': admin-ий тэмдэглэл хадгалах дүрэм (update) статусыг 4 утгын нэг байхыг шаарддаг; онлайн мөрд
    // admin үүнийг ашиглахгүй — жинхэнэ төлөв UB Beauty-ээс уншигдана
    data: { source: 'ub', status: 'new', ubId, service, date, time, doctor: oneLine(o.doctor, 80) },
  };
}
