/**
 * «Онлайн үзлэг» — нэг эх үүсвэрээс (IP хаяг, захиалга) ирэх хүсэлтийн хязгаар: UB Beauty-ийн нууц түлхүүртэй уншилтыг (минутад тоотой,
 * автомат шалгагчтай хамтын), сангийн өдрийн үнэгүй уншилтыг (сайт, чаттай хамтын) НЭГ хүн дуусгахаас сэргийлнэ. Санах ойд, instance
 * бүрд тусдаа тоологддог тул олон хаягнаас зэрэг хийсэн том халдлагыг энэ зогсоохгүй. IP хаанаас ч бичигдэхгүй, логлогдохгүй. Гар утасны
 * оператор олон хүнийг нэг хаягаар гаргадаг тул хязгаарыг ӨГӨӨМӨР тавина.
 */
export const DAY_MS = 86_400_000;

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

/**
 * Өдрийн хязгаар: нэг захиалга, нэг хаяг, бүгд нийлээд. Минутын хязгаартаа багтаад өдөржин асуудаг нэг хүнийг барина. Татгалзсан хүсэлт
 * нийт тооноос ХАСАГДАХГҮЙ: хаагдсан нэг нь бусдын замыг хааж чадахгүй.
 */
export function createBudget({ perKey, perIp, total, now = Date.now }) {
  const [keys, ips, all] = [perKey, perIp, total].map((max) => createLimiter({ max, windowMs: DAY_MS, now }));
  return { take: (key, ip) => ips.take(ip) && keys.take(key) && all.take('') };
}

/** Vercel-ийн тавьдаг толгой (хөтчөөс ирсэн ижил нэртэйг нь Vercel дарж бичдэг). Байхгүй бол бүгд нэг хязгаарт */
export const clientIp = (request) => (request.headers.get('x-real-ip') || (request.headers.get('x-forwarded-for') || '').split(',')[0]).trim().slice(0, 64) || '-';
