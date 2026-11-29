/**
 * Чатаар цаг захиалах — утасны дугаарын дүрэм. ЦЭВЭР модуль (import: ../guardrails.js).
 *
 * Дугаарыг ХАДГАЛАХГҮЙ: webhook-ийн задлах шатанд (social/meta-events.js) түүхий текстээс САНАХ ОЙД барьж, тэр хүсэлт
 * дотроо UB Beauty руу дамжуулна (booking/engine.js). Firestore, лог, Claude руу хэзээ ч явахгүй — тэнд «[утас]» л байна.
 * Дүрэм = UB Beauty-ийн src/lib/phone.ts (normalizePhone, isMnMobile)-тэй ИЖИЛ: цифрээс бусдыг хасна, 8-аас урт бөгөөд
 * 976-аар эхэлбэл угтварыг хасна, 8 орон, 5–9-өөр эхэлнэ.
 */
import { findPii } from '../guardrails.js';

export const MN_MOBILE_RE = /^[5-9]\d{7}$/;

/** @param {unknown} raw @returns {string|null} Монгол гар утас (8 орон) эсвэл null */
export function normalizeMnMobile(raw) {
  let d = String(raw ?? '').normalize('NFKC').replace(/\D/g, '');
  if (d.length > 8 && d.startsWith('976')) d = d.slice(3);
  return MN_MOBILE_RE.test(d) ? d : null;
}

/**
 * Нэг мессежийн авч яваа ЦОР ГАНЦ утас. Meta-ийн «утасны дугаараа илгээх» товчны payload зөв бол түүнийг; эс бөгөөс
 * түүхий текстэд (нууцлалын «[утас]»-тай ИЖИЛ regex — guardrails.js findPii) олдсон бүх утас НЭГ л Монгол дугаар байвал.
 * Хоёр өөр дугаар, гадаад дугаар, олдоогүй → null (таамаглахгүй — «дугаараа дахин илгээнэ үү»).
 * @param {unknown} rawText @param {unknown} [rawQuickReplyPayload] @returns {string|null}
 */
export function pickLivePhone(rawText, rawQuickReplyPayload) {
  const fromButton = typeof rawQuickReplyPayload === 'string' ? normalizeMnMobile(rawQuickReplyPayload) : null;
  if (fromButton) return fromButton;
  if (typeof rawText !== 'string' || !rawText) return null;
  const hits = findPii(rawText).filter((h) => h.kind === 'phone');
  if (!hits.length) return null;
  const found = new Set();
  let rest = rawText.normalize('NFKC');
  for (const h of hits) {
    const p = normalizeMnMobile(h.match);
    if (!p) return null;
    found.add(p);
    rest = rest.split(h.match).join(' ');
  }
  // Олдсон дугаараас гадна өөр урт тоо (хоёр дахь дугаар утасны regex-ийн заагт таарахгүй үлддэг — «99112233 88112233») байвал
  // аль нь болохыг таамаглахгүй
  if ((rest.match(/\d/g) || []).length > 2) return null;
  return found.size === 1 ? [...found][0] : null;
}

/** '99112233' → '99****33' — үйлчлүүлэгч алдаатай бичсэнээ төлбөрөөс өмнө анзаарна; хадгалагдах текстэд PII биш */
export function maskPhone(phone) {
  const p = normalizeMnMobile(phone);
  return p ? `${p.slice(0, 2)}****${p.slice(6)}` : '';
}
