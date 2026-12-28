/* ==========================================================================
   SKIN AID — consult-draft.js (ES module)
   Асуумжийн НООРОГ: утас дуудлага ирэх, камер нээхэд хуудас дахин ачаалагдах үед бичсэн зүйл алдагдахгүй. Зөвхөн энэ төхөөрөмжид,
   ШИФРЛЭЖ хадгална; түлхүүр нь энд үлдэхгүй: захидлын хүчинтэй холбоосоор орсон үед л сервер өгнө (tokens.js draftKey — үзлэг бүрт нэг тул
   и-мэйлээ засаж шинэ холбоос авсан ч үргэлжилнэ). Төхөөрөмжийн файлаас уншигдахгүй, ГЭХДЭЭ хөтчийн түүхэнд холбоос нь үлддэг: яг энэ
   хөтчийг ашигладаг өөр хүн түүгээр дуусгаагүй асуумжийг нээж чадна (нууцлалын бодлогод бичсэн). Илгээмэгц, эсвэл хугацаа нь дуусахад устана.
   Хөтөч хадгалахыг зөвшөөрөхгүй бол (хувийн горим) `works` = false: хуудас үүнийг хэлнэ, асуумж ноороггүй ч ажиллана.
   Тест: tools/test/consult-form-page.test.mjs
   ========================================================================== */
const PREFIX = 'cs-form:';
const text = new TextEncoder();

const toBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(s)));

/**
 * @param {string} id үзлэгийн дугаар
 * @param {string} secret серверийн өгсөн түлхүүр; хоосон = асуумж хаагдсан: ноорог тайлагдахгүй, шинээр хадгалахгүй, арилгаж л болно
 * @returns {Promise<{ works: boolean, load(): Promise<any>, save(data: any, until: number): Promise<void>, clear(): Promise<void> }>}
 */
export async function openDraft(id, secret) {
  let key = null;
  let name = '';
  try {
    name = PREFIX + toBase64((await digest(`cs-form-name.v1.${id}`)).subarray(0, 12));
    if (secret) key = await crypto.subtle.importKey('raw', await digest(`cs-form-draft.v1.${id}.${secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']);
    localStorage.setItem(`${PREFIX}?`, '');     // бичиж болох эсэх; доорх цэвэрлэгээнд арилна
    for (const k of Object.keys(localStorage).filter((x) => x.startsWith(PREFIX))) {
      if (!(Number(localStorage.getItem(k).split('.')[0]) > Date.now())) localStorage.removeItem(k);
    }
  } catch (_) { key = null; }
  // Дараалуулна: хуучин хадгалалт нь шинээ дарахгүй
  let last = Promise.resolve();
  const queue = (job) => { last = last.then(job).catch(() => {}); return last; };
  return {
    works: Boolean(key),
    async load() {
      try {
        const [, iv, data] = localStorage.getItem(name).split('.');
        return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data))));
      } catch (_) { return null; }              // ноороггүй, эвдэрсэн
    },
    save: (data, until) => (key ? queue(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text.encode(JSON.stringify(data)));
      localStorage.setItem(name, `${until}.${toBase64(iv)}.${toBase64(new Uint8Array(sealed))}`);
    }) : last),
    clear: () => queue(async () => { localStorage.removeItem(name); }),
  };
}
