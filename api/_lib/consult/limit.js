/**
 * «Онлайн үзлэг» — нэг эх үүсвэрээс (IP хаяг, захиалга) ирэх хүсэлтийн хязгаар. Санах ойд, instance бүрд тусдаа: UB Beauty-ийн нууц
 * түлхүүртэй уншилтыг (минутад тоотой, автомат шалгагчтай хамтын), сангийн өдрийн уншилтыг нэг нь дуусгахаас сэргийлнэ. IP хаанаас ч
 * бичигдэхгүй, логлогдохгүй. Гар утасны оператор олон хүнийг нэг хаягаар гаргадаг тул хязгаарыг ӨГӨӨМӨР тавина.
 */
export function createLimiter({ max, windowMs, now = Date.now, keys = 2000 }) {
  const seen = new Map();                                 // түлхүүр → { from, n }
  return {
    /** @param {string} key @returns {boolean} энэ хүсэлтийг авах эсэх */
    take(key) {
      const t = now();
      const row = seen.get(key);
      if (row && t - row.from < windowMs) {
        row.n += 1;
        return row.n <= max;
      }
      seen.delete(key);
      if (seen.size >= keys) for (const [k, r] of seen) if (t - r.from >= windowMs || seen.size >= keys) seen.delete(k);   // хуучнаас нь
      seen.set(key, { from: t, n: 1 });
      return true;
    },
  };
}

/** Vercel-ийн тавьдаг толгой (хөтчөөс ирсэн ижил нэртэйг нь Vercel дарж бичдэг). Байхгүй бол бүгд нэг хязгаарт */
export const clientIp = (request) => (request.headers.get('x-real-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0]).trim().slice(0, 64) || '-';
