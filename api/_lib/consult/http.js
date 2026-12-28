/**
 * «Онлайн үзлэг» — асуумжийн (form-api.js), эмчийн (doctor-api.js) хаягийн нийтлэг хэсэг: хариу, биеийг хязгаартай унших, алдааны код.
 * Лог, сан, гадны хүсэлтгүй.
 */
export const SITE_ORIGIN = 'https://www.skinaid.mn';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
export const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' } });
export const fail = (status, error, more = {}) => json({ ok: false, error, ...more }, status);
/** Зураг: хөтөч, завсрын сервер хадгалахгүй */
export const jpeg = (bytes) => new Response(bytes, { headers: { ...HEADERS, 'Cache-Control': 'private, no-store', 'Content-Type': 'image/jpeg', 'Content-Length': String(bytes.length) } });

/** Биеийг хязгаартай уншина: `content-length` худал, эсвэл байхгүй байсан ч хязгаараас цааш санах ойд авахгүй. @returns {Promise<Buffer|null>} null = хэт том */
export async function readBytes(request, max) {
  if (Number(request.headers.get('content-length') ?? '0') > max) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > max) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** JSON объект. @returns {Promise<{ body: Record<string, any> } | { refused: Response }>} */
export async function readJson(request, max) {
  let raw;
  try {
    raw = await readBytes(request, max);
  } catch {
    return { refused: fail(400, 'bad_json') };
  }
  if (!raw) return { refused: fail(413, 'too_large') };
  let body;
  try {
    body = JSON.parse(raw.toString('utf8'));
  } catch {
    body = null;
  }
  return body && typeof body === 'object' && !Array.isArray(body) ? { body } : { refused: fail(400, 'bad_json') };
}

export const isType = (request, type) => (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() === type;
/** Логт бичих код: сангийн төлөв эсвэл алдааны ангийн нэр. Мессежид нь зам, хаяг орж болох тул ХЭЗЭЭ Ч логлохгүй */
export const kindOf = (e) => (e && e.name === 'FirestoreError'
  ? `firestore_${e.status || e.httpStatus}`
  : String((e && e.constructor && e.constructor.name) || 'Error').replace(/\W/g, '').slice(0, 40));
/** Өөр ажил энэ хооронд өөрчилсөн, эсвэл баримтыг устгасан — бичилт ГАРЦААГҮЙ ороогүй: дахин уншиж оролдоно */
export const conflict = (e) => Boolean(e && (e.isPrecondition || e.isNotFound));
