/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг: серверийн дуудлага ба хуваалцах жижиг туслахууд (m-consult.js, m-consult-visits.js,
   m-consult-settings.js). Сервер: POST /api/consult-admin (api/_lib/consult/admin-api.js, visits-admin.js) — Firebase ID token-оор.
   ========================================================================== */
import { fmtDate, session } from './core.js?v=2c361933';
import { snack } from './ui.js?v=c5fa361e';

/** Функцийн дээд хугацаа 30 с */
const API_TIMEOUT_MS = 35_000;
export const MEET_PREFIX = 'https://meet.google.com/';
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const codeErr = (code, body) => Object.assign(new Error(code), { apiCode: code, body });
export async function api(action, payload = {}) {
  if (!session.user) throw codeErr('unauthorized');
  let token;
  // Сүлжээгүй үед token шинэчлэгдэхгүй — үүнийг «нэвтрэлт дууссан» гэж хэлэхгүй
  try { token = await session.user.getIdToken(); } catch (e) { throw codeErr(e && e.code === 'auth/network-request-failed' ? 'network' : 'unauthorized'); }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), API_TIMEOUT_MS);
  let res;
  try {
    res = await fetch('/api/consult-admin', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }), cache: 'no-store', signal: ctl.signal });
  } catch (_) { throw codeErr(ctl.signal.aborted ? 'client_timeout' : 'network'); } finally { clearTimeout(timer); }
  let j = null;
  try { j = await res.json(); } catch (_) { j = null; }
  // JSON биш хариу: 404/405/501 (localhost, GitHub Pages) = функц энэ хаяг дээр алга
  if (!j || typeof j !== 'object' || (!j.ok && typeof j.error !== 'string')) throw codeErr([404, 405, 501].includes(res.status) ? 'no_server' : 'server_error');
  if (!res.ok || !j.ok) throw codeErr(j.error, j);
  return j;
}

/** Дэлгэцийн мэдэгдэл: шинэ нь өмнөхөө хаана. Алдааны мэдэгдэл өөрөө хаагддаггүй тул эс бөгөөс «уншиж чадсангүй», «шалгалаа» хоёр зэрэг
 *  харагдана (үр дүн нь товчныхоо дэргэд бичээстэй хэвээр) */
let last = null;
export function say(text, o) { last?.dismiss(); last = snack(text, o); }

/** Элемент үүсгэнэ — текстийг ЗӨВХӨН textContent-ээр (XSS хамгаалалт) */
export const row = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
/** Серверийн огноо (ISO мөр эсвэл мс) → «2027-01-12 14:00»; хоосон, буруу утга = '' */
export const when = (v) => { const d = new Date(v); return v && Number.isFinite(d.getTime()) ? fmtDate(d) : ''; };
/** Meet-ийн холбоос (зөвхөн meet.google.com) → товч; өөр утга бол null */
export function meetLink(link, text = 'Meet нээх') {
  if (typeof link !== 'string' || !link.startsWith(MEET_PREFIX)) return null;
  const a = row('a', 'btn btn--outline btn--sm', text);
  a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
  return a;
}
/** Үйлдлийн дараа фокус <body> рүү унасан бол (товч идэвхгүй болох, мөр дахин зурагдах үед) буцааж тавина; өөр газар шилжсэн бол булаахгүй */
export function refocus(target) {
  const a = document.activeElement;
  if (a && a !== document.body && a !== document.documentElement) return;
  const t = typeof target === 'function' ? target() : target;
  if (t && t.isConnected && !t.disabled && !t.hidden) t.focus({ preventScroll: true });
}
/** Санах ойд хуулна → амжилттай эсэх */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
}
