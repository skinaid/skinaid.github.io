/**
 * «Онлайн үзлэг» — үйлчлүүлэгчийн оруулсан ЗУРГИЙГ бүтцээр нь шалгаж цэвэрлэнэ (цэвэр функц, сан, импортгүй).
 *
 * Хуудас зургийг илгээхээсээ өмнө хөтөч дээрээ дахин зурдаг (consult-photo.js) тул байршил (GPS), төхөөрөмжийн мэдээлэл аль хэдийн
 * алга болсон байдаг. Гэвч сервер хөтчид ИТГЭХГҮЙ: энд хэсэг бүрийг нь өөрөө уншиж,
 *   · жинхэнэ, бүтэн JPEG биш бол татгалзана (HTML, SVG, өөр төрлийн файл «зураг» нэрээр хадгалагдахгүй);
 *   · зургийг задлахад хэрэгтэй хэсгийг л үлдээнэ — EXIF, GPS, XMP, тайлбар, жижиг хувилбар, төгсгөлийн дараах өгөгдөл бүгд хаягдана;
 *   · олон мянган давхаргатай «бөмбөг» файлыг авахгүй: жижиг хэмжээтэй ч эмчийн хөтчийг минутаар гацаана (MAX_SCANS);
 *   · хэмжээг нь (өргөн, өндөр) файлаас нь уншина.
 */

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
/** Хөтөч задалж чаддаг гурван төрөл: baseline, extended, progressive */
const FRAME = new Set([0xc0, 0xc1, 0xc2]);
/** Задлахад хэрэгтэй хүснэгтүүд: DHT, DQT, DRI */
const TABLE = new Set([0xc4, 0xdb, 0xdd]);
/** Жинхэнэ progressive зураг 10 орчим давхаргатай */
export const MAX_SCANS = 100;

const starts = (b, at, text) => b.length >= at + text.length && b.toString('latin1', at, at + text.length) === text;

/** Мэдээллийн (APPn) хэсгээс зөвхөн өнгийг зөв харуулахад нөлөөлдгийг нь үлдээнэ */
function useful(marker, body) {
  if (marker === 0xe0) return body.length === 14 && starts(body, 0, 'JFIF\0');         // 14-өөс урт бол дотроо жижиг зурагтай
  if (marker === 0xe2) return starts(body, 0, 'ICC_PROFILE\0');
  if (marker === 0xee) return body.length === 12 && starts(body, 0, 'Adobe');
  return false;
}

/**
 * @param {Uint8Array} input
 * @returns {{ bytes: Buffer, width: number, height: number } | null} null = бүтэн, хөтөч нээж чадах JPEG биш
 */
export function cleanJpeg(input) {
  const b = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== SOI) return null;
  const keep = [b.subarray(0, 2)];
  let size = null;
  let scans = 0;
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i += 1;                                                   // хэсэг хоорондын дүүргэгч
    const marker = b[i + 1];
    if (marker === EOI) return size && scans ? { bytes: Buffer.concat([...keep, Buffer.from([0xff, EOI])]), ...size } : null;
    const at = i + 2;
    if (marker === undefined || at + 2 > b.length) return null;
    const end = at + b.readUInt16BE(at);
    if (end < at + 2 || end > b.length) return null;
    const body = b.subarray(at + 2, end);
    if (FRAME.has(marker)) {
      if (size || body.length < 6 || body[0] !== 8) return null;                         // нэг зурагт нэг хүрээ, 8 битийн өнгө
      size = { height: body.readUInt16BE(1), width: body.readUInt16BE(3) };
      if (!size.width || !size.height) return null;
      keep.push(b.subarray(i, end));
    } else if (TABLE.has(marker) || marker === SOS) {
      if (marker === SOS && !size) return null;
      keep.push(b.subarray(i, end));
    } else if (marker >= 0xe0 && marker <= 0xef) {
      if (useful(marker, body)) keep.push(b.subarray(i, end));
    } else if (marker !== 0xfe) return null;                                             // 0xfe = тайлбар: хаяна; бусад нь танихгүй
    i = end;
    if (marker !== SOS) continue;
    // Зургийн өгөгдөл: дараагийн жинхэнэ хэсэг хүртэл (FF00 = энгийн утга, FFD0–FFD7 = дахин эхлэх цэг)
    scans += 1;
    if (scans > MAX_SCANS) return null;
    let j = end;
    for (;;) {
      j = b.indexOf(0xff, j);
      if (j < 0 || j + 1 >= b.length) return null;                                       // төгсгөлгүй: дутуу ирсэн
      const next = b[j + 1];
      if (next !== 0 && (next < 0xd0 || next > 0xd7)) break;
      j += 2;
    }
    keep.push(b.subarray(end, j));
    i = j;
  }
  return null;
}
