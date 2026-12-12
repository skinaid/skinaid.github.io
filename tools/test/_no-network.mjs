// Тестийн туслах (тест биш): тест бодит сүлжээ рүү ХЭЗЭЭ Ч хандахгүй (UB Beauty, Meta, Firebase, Anthropic, QPay).
// Тест бүр `fetch`-ийг тарьж өгдөг (хуурамч Firestore / UB / Meta / Claude). Тарихаа мартсан дуудлага энд баригдана:
// алдаа шиднэ, мөн гарах кодыг 1 болгоно — код тэр алдааг «сүлжээ унасан» гэж залгиад цааш явсан ч тестийн файл УНАНА.
// Хуурамч серверүүд (_fake-firestore.mjs, _fake-ub.mjs) энэ файлыг ачаалдаг тул тэднийг ашигладаг тест бүр хамгаалалттай.
// (2026-12-07: cron-ын нэг тест fetch тариагүйгээс тест ажиллах бүрд Meta-ийн API руу хуурамч token-оор хандаж байсныг олж зассан.)
export async function blockedFetch(input) {
  let where = 'тодорхойгүй хаяг';
  try {
    const u = new URL(typeof input === 'string' ? input : input?.url ?? String(input));
    where = `${u.origin}${u.pathname}`;   // query-г хэвлэхгүй (token байж болзошгүй)
  } catch { /* хаяг биш */ }
  process.exitCode = 1;
  console.error(`✖ ТЕСТ БОДИТ СҮЛЖЭЭ РҮҮ ХАНДАХЫГ ОРОЛДЛОО: ${where} — fetch-ийг тарьж өгнө үү (tools/test/_no-network.mjs)`);
  throw new TypeError('test network guard: real fetch is blocked');
}

globalThis.fetch = blockedFetch;
