/**
 * Админаас оруулсан зургийг (`content_images/<id>`) нийтийн хаягаар өгөх уншигч. Сангийн өдрийн үнэгүй уншилтыг (50,000 — сайт, админ,
 * чат нийлээд) гадны хүн дуусгахаас хамгаална: хамгаалалтгүй үед зохиомол id бүр, мөн жинхэнэ зургийн хаягт нэмсэн илүү параметр бүр
 * (CDN-ийг тойрдог) нэг уншилт болдог байв.
 *
 *   1. Зураг хэзээ ч өөрчлөгддөггүй → нэг уншаад санах ойд барина: хэдэн удаа, ямар параметртэй асуусан ч нэг л уншилт.
 *   2. Танихгүй id-г сангаас шууд уншина. ОЛДООГҮЙ нь л өдрийн эрхээс хасагдана (нэг хаягт, нийтдээ).
 *   3. Эрх дууссаны дараа id бүрийг уншихгүй, хадгалсан зургуудын ЖАГСААЛТААР шалгана: эхэнд нь бүтэн, дараа нь зөвхөн шинээр
 *      нэмэгдсэнийг, хоёр минутад дунджаар нэг удаа. Сайтад байгаа зураг ямагт гарна; олон хаягнаас зэрэг халдаж байх үед дөнгөж
 *      оруулсан зураг л хоёр минут хүртэл хүлээж болно.
 *
 * Нэг серверийн (instance) өдрийн дээд тал ≈ 850 + зургийн тоо × 2 уншилт, хэдэн сая хүсэлт ирсэн ч. Тоолол санах ойд, сервер бүрд
 * тусдаа: Vercel-ээр олон арван сервер зэрэг асаалгах том халдлагад нэмэлт хана хэрэгтэй (README «Хязгаар, анхаарах зүйл»).
 * Хаяг (IP) хаана ч бичигдэхгүй, логлогдохгүй.
 */
const DAY_MS = 86_400_000;
const MISSES_PER_ADDRESS = 12;       // админ нэг хадгалалтаар 12 хүртэл зураг оруулж, бүгдийг нь зэрэг нээдэг
const MISSES_PER_DAY = 60;
const LIST_EVERY_MS = 120_000;
const LIST_BURST = 3;                // тайван байсны дараа дараалан хэдэн удаа шинэчилж болох (алдаа гарвал дахин оролдох нөөц)
const LIST_OVERLAP_MS = 300_000;     // серверийн цагийн зөрүү, дөнгөж бичигдэж буй зургийг алгасахгүйн тулд
const LIST_MAX = 5000;
const PICTURES_MAX = 1000;           // зураг бүр ≤ 360 KB → санах ойд ≤ 360 MB. Сайтын зураг үүнээс олон болбол өсгөнө

/**
 * @param {{ db: { get: Function, query: Function }, decode: (data: unknown) => ({ bytes: Buffer, mime: string } | null), now?: () => number }} deps
 */
export function createContentImages({ db, decode, now = Date.now }) {
  const pictures = new Map();        // id → уншсан (эсвэл уншиж буй) зураг
  const stored = new Set();          // жагсаалтаас мэдсэн id
  let misses = { day: -1, all: 0, by: new Map() };
  let listedAt = 0;
  let nextListAt = 0;
  let listing = null;

  function load(id) {
    const inList = stored.has(id);
    const task = db.get('content_images/' + id).then((doc) => decode(doc?.data?.data));
    const drop = () => { if (pictures.get(id) === task) pictures.delete(id); };
    pictures.set(id, task);
    if (pictures.size > PICTURES_MAX) pictures.delete(pictures.keys().next().value);
    // Олдоогүй, эвдэрсэн, алдаа гарсныг санахгүй. Жагсаалтад байсан ч сангаас устсан бол хасна — эс бөгөөс хүсэлт бүр уншилт болно
    task.then((image) => { if (!image) { drop(); if (inList) stored.delete(id); } }, drop);
    return task;
  }

  /** Өдрийн эрхээс уншихаас ӨМНӨ хасна (зэрэг ирсэн мянган хүсэлт хязгаарыг давахгүй). Буцаах функц: зураг олдвол эрхийг сэргээнэ */
  function reserve(address) {
    const day = Math.floor(now() / DAY_MS);
    if (misses.day !== day) misses = { day, all: 0, by: new Map() };
    const book = misses;
    const own = book.by.get(address) || 0;
    if (book.all >= MISSES_PER_DAY || own >= MISSES_PER_ADDRESS) return null;
    book.all += 1;
    book.by.set(address, own + 1);
    return () => { book.all -= 1; book.by.set(address, book.by.get(address) - 1); };
  }

  async function list() {
    const startedAt = now();
    const rows = await db.query({
      collection: 'content_images',
      select: ['createdAt'],         // зургийн өгөгдлийг татахгүй
      where: listedAt ? [['createdAt', '>', new Date(listedAt - LIST_OVERLAP_MS)]] : [],
      orderBy: [['createdAt', 'desc']],
      limit: LIST_MAX,
    });
    for (const row of rows) stored.add(row.id);
    listedAt = startedAt;
  }

  /** Жагсаалтад байгаа эсэх; одоо шинэчлэх эрхгүй тул хэлж чадахгүй бол null */
  async function listed(id) {
    if (listing) await listing.catch(() => {});   // энэ хүсэлтээс өмнө эхэлсэн байж болох тул «алга» гэдэгт нь итгэхгүй
    if (stored.has(id)) return true;
    if (!listing) {
      const at = Math.max(nextListAt, now() - (LIST_BURST - 1) * LIST_EVERY_MS);
      if (at > now()) return null;
      nextListAt = at + LIST_EVERY_MS;
      listing = list().finally(() => { listing = null; });
    }
    await listing;
    return stored.has(id);
  }

  return {
    /**
     * @param {string} id @param {string} address
     * @returns {Promise<{ image: { bytes: Buffer, mime: string } | null, retryAfter?: number }>} retryAfter > 0 = одоо шалгах боломжгүй (секунд)
     */
    async find(id, address) {
      if (!pictures.has(id) && !stored.has(id)) {
        const refund = reserve(address);
        if (refund) {
          const image = await load(id);
          if (image) refund();
          return { image };
        }
        const there = await listed(id);
        if (!there) return { image: null, retryAfter: there === null ? LIST_EVERY_MS / 1000 : 0 };
      }
      return { image: await (pictures.get(id) || load(id)) };
    },
  };
}
