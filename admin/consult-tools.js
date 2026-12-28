/* ==========================================================================
   SKIN AID — Онлайн үзлэгийн хоёр хуудасны (админы «Онлайн үзлэг» цэс, эмчийн /admin/online) хуваалцах туслахууд: серверийн дуудлага,
   элемент үүсгэх, огноо, Meet холбоос. ИМПОРТГҮЙ — эмчийн хуудас Firestore, App Check, админы модулиудыг ачаалахгүй.
   ========================================================================== */
/** Функцийн дээд хугацаа 30 с; зургийн файл удаан сүлжээгээр татагдаж болно */
const API_TIMEOUT_MS = 35_000;
const FILE_TIMEOUT_MS = 90_000;
export const MEET_PREFIX = 'https://meet.google.com/';
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const codeErr = (code, body) => Object.assign(new Error(code), { apiCode: code, body });
/**
 * Серверийн дуудлага: JSON хүсэлт, Firebase ID token-той.
 * @param {string} url @param {() => { getIdToken(): Promise<string> } | null} who нэвтэрсэн хүн
 * @returns {(action: string, payload?: object, file?: boolean) => Promise<any>} JSON хариу (file = зургийн файл, Blob); алдаа = `apiCode`-той Error
 */
export const caller = (url, who) => async (action, payload = {}, file = false) => {
  const user = who();
  if (!user) throw codeErr('unauthorized');
  let token;
  // Сүлжээгүй үед token шинэчлэгдэхгүй — үүнийг «нэвтрэлт дууссан» гэж хэлэхгүй
  try { token = await user.getIdToken(); } catch (e) { throw codeErr(e && e.code === 'auth/network-request-failed' ? 'network' : 'unauthorized'); }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), file ? FILE_TIMEOUT_MS : API_TIMEOUT_MS);
  const lost = () => codeErr(ctl.signal.aborted ? 'client_timeout' : 'network');
  try {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }), cache: 'no-store', signal: ctl.signal });
    } catch (_) { throw lost(); }
    if (file && res.ok) { try { return await res.blob(); } catch (_) { throw lost(); } }
    let j = null;
    try { j = await res.json(); } catch (_) { if (ctl.signal.aborted) throw lost(); }
    // JSON биш хариу: 404/405/501 (localhost, GitHub Pages) = функц энэ хаяг дээр алга
    if (!j || typeof j !== 'object' || (!j.ok && typeof j.error !== 'string')) throw codeErr([404, 405, 501].includes(res.status) ? 'no_server' : 'server_error');
    if (!res.ok || !j.ok) throw codeErr(j.error, j);
    return j;
  } finally { clearTimeout(timer); }
};

/** Элемент үүсгэнэ — текстийг ЗӨВХӨН textContent-ээр (XSS хамгаалалт) */
export const row = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const DATE_FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
/** Серверийн огноо (ISO мөр эсвэл мс) → «2027-01-12 14:00» (Улаанбаатарын цаг); хоосон, буруу утга = '' */
export const when = (v) => { const d = new Date(v); return v && Number.isFinite(d.getTime()) ? DATE_FMT.format(d).replace(',', '') : ''; };
/** Шинэ цонхонд нээгдэх холбоос. `prefix`-ээр эхлээгүй хаяг (серверийн буруу, хөндлөнгийн утга) = null: холбоос болгохгүй */
export function tabLink(link, prefix, text, cls = 'btn btn--outline btn--sm') {
  if (typeof link !== 'string' || !link.startsWith(prefix)) return null;
  const a = row('a', cls, text);
  a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
  return a;
}
export const meetLink = (link, text = 'Meet нээх', cls) => tabLink(link, MEET_PREFIX, text, cls);
/**
 * Үйлдлийн дараа фокус алдагдсан бол (товч идэвхгүй болох, далдлагдах, мөр дахин зурагдах үед) буцааж тавина; өөр газар шилжсэн бол булаахгүй.
 * Алдагдсан = <body> эсвэл `target`-ийг агуулсан бүрхүүл (Safari дарсан товчийг биш, түүний `tabindex`-тэй бүрхүүлийг фокусалдаг). Дөнгөж
 * далдалсан товч, хаасан цонх (Safari) дараагийн зурагдалт хүртэл «фокустай» хэвээр харагддаг тул түүнийг мөн алдагдсанд тооцно.
 */
export function refocus(target) {
  const t = typeof target === 'function' ? target() : target;
  if (!t || !t.isConnected || t.disabled || t.hidden) return;
  const a = document.activeElement;
  if (!a || a.contains(t) || a.closest('[hidden], dialog:not([open])') || a.disabled) t.focus({ preventScroll: true });
}
/** Санах ойд хуулна → амжилттай эсэх */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
}
