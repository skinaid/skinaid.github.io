/* ==========================================================================
   SKIN AID — consult-form.js (ES module)
   «Онлайн үзлэг»-ийн АСУУМЖ, ЗУРГИЙН хуудас: /online-uzleg/asuumj#<үзлэг>.<түлхүүр> (холбоос нь үйлчлүүлэгчийн захидалд очно).

   - Асуулт, шалгалт, бичвэр = consult-form-schema.js (сервер ижил файлаар дахин шалгана). Энэ файлд зөвхөн дэлгэц.
   - Түлхүүрийг хаягийн мөрөөс уншаад арилгана; энэ табдаа (sessionStorage) үлдэнэ → дахин ачаалахад ажиллана.
   - Бичсэн зүйл шифрлэгдэж төхөөрөмжид түр хадгалагдана (consult-draft.js). Зураг сонгомогц серверт очно, эмчид зөвхөн «илгээх» дарсны
     дараа, дэлгэц дээр харагдаж байгаа нь л очно. Илгээсэн хариултыг энэ хуудас ХЭЗЭЭ Ч буцааж харуулахгүй — сервер ч өгдөггүй.
   - Нууц эрхтэн орчмын зургийг ХЭЗЭЭ Ч нэхэхгүй: асуудал зөвхөн тэр хэсэгт бол зургийн хэсэг гарахгүй; зураг авах газар бүрт NO_PRIVATE.
   - Хуудсанд гадны юм (фонт, хэмжилт, скрипт) байхгүй: vercel.json-ийн CSP хориглоно. Бичвэр зөвхөн textContent-оор орно.
   Тест: tools/test/consult-form-page.test.mjs
   ========================================================================== */
import { alertOf, ALERTS, alertsFor, FACE_SET, FORM_VERSION, NAME_MAX, NO_PRIVATE, NOT_EMERGENCY, PHOTO, PHOTO_GUIDE, PHOTO_KINDS, PHOTO_SETS, photoProblem, PRIVACY, privateOnly, readAnswers, shows, STEPS, TERMS, urgentAlerts } from './consult-form-schema.js?v=4b1db0f6';
import { openDraft } from './consult-draft.js?v=46e36c68';
import { preparePhoto } from './consult-photo.js?v=9b739f26';

const API = '/api/consult-form';
const CALL_MS = 25000;
const CHECK_MS = 8000;                               // хариу нь ирээгүй илгээлт очсон эсэхийг асуух
const PHOTO_MS = 90000;                              // удаан сүлжээнд 1 MB орчим зураг
const RETRY_MS = [1500, 4000];
const KEEP_MS = 400;                                 // бичиж дууссанаас хойш ноорогт хадгалах
const AGE_MS = 900;                                  // «34»-ийн «3» дээр хүүхдийн асуулт гаргахгүй хүлээх
const CALM_MS = 500;                                 // дэлгэц солигдмогц товшилтыг үл тоох (хоёр дарсан)
const DAY = 86400000;
const TAB = 'cs-form';                               // sessionStorage: энэ табын холбоос; TAB_V: татаж үзсэн хувилбар; TAB_N: илгээх үед шинэчилсэн
const TAB_V = 'cs-form-v';
const TAB_N = 'cs-form-n';
const LINK = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([1-9]\d{0,3}\.[A-Za-z0-9_-]{43})$/;
const PHONE = '7600-0505';
const TEL = { [PHONE]: 'tel:+97676000505', 103: 'tel:103' };
/** Дахин оролдоход засрах алдаа; хүсэлт нь серверт очсон ч байж болно */
const TEMPORARY = new Set(['network', 'busy', 'server_error']);
/** Энэ холбоосоор цааш хийх зүйл үлдээгүй: хаагдсан, хаягаа зассан, устгасан */
const ENDED = new Set(['closed', 'old_link', 'bad_token', 'not_found']);
const later = (code) => (code === 'network' ? 'Интернэтээ шалгаад дахин оролдоно уу.' : 'Хэсэг хүлээгээд дахин оролдоно уу.');

const root = document.getElementById('cf');
const S = {
  id: '', token: '', draft: null,
  view: null,                                        // серверийн хэлсэн байдал (forms.js formView)
  answers: {},                                       // бичсэн байдлаараа; шалгагдсаныг readAnswers гаргана
  step: STEPS[0].id,
  errors: new Map(),                                 // асуулт → алдаа («Үргэлжлүүлэх» дарахад бичигдэж, засмагц арилна)
  // Илгээгээгүй зургууд (newPhoto). held = сервер хүлээж авсан, stop = илгээж эхэлсэн; state: wait → work → send → ok | fail,
  // drop = хасаж байна
  photos: [],
  lost: {},                                          // дахин ачаалахаас өмнө сонгосон ч орж амжаагүй зургийн тоо
  alerts: [],
  busy: false,                                       // илгээж байна: энэ хооронд хариулт, зураг, алхам өөрчлөгдөхгүй
  tried: new Set(),                                  // хариу нь ирээгүй илгээлтүүд
};
let screen = {};                                     // одоогийн дэлгэцийг шинэчлэх функцүүд; going = «Илгээх» дарсан (`once`)
let shownAt = 0;
let keepTimer = 0;                                   // 0 = хадгалаагүй өөрчлөлт алга

/* ---------- Туслах ---------- */
/** DOM элемент. Бичвэр хүүхэд нь textContent болж орно */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (typeof v === 'function') n.addEventListener(k, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return n;
}
/** Энэ файл доторх тогтмол SVG */
function svg(markup) {
  const t = document.createElement('template');
  t.innerHTML = markup;
  return t.content.firstElementChild;
}
const icon = (d) => svg(`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`);
const ICON = {
  camera: '<path d="M4 8h3l1.6-2.4h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.6"/>',
  album: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 5"/><circle cx="15.5" cy="9.5" r="1.2"/>',
  back: '<path d="m14 6-6 6 6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  remove: '<path d="M6 6l12 12M18 6 6 18"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2Z"/>',
};
const session = {
  get(k) { try { return sessionStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); return true; } catch (_) { return false; } },
};
const WEEK = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
/** Улаанбаатарын цаг: үйлчлүүлэгчийн төхөөрөмж өөр бүсэд байсан ч */
function when(ms) {
  const d = new Date(ms + 8 * 3600000);
  return { day: `${d.getUTCMonth() + 1}-р сарын ${d.getUTCDate()}`, week: `${WEEK[d.getUTCDay()]} гараг`, time: d.toISOString().slice(11, 16) };
}
/** Утасны дугаар мөр дундуур таслагдахгүй */
const prose = (s) => s.split(/(\d{4}-\d{4})/).map((x, i) => (i % 2 ? el('span', { class: 'nb' }, x) : x));
const free = () => [' ', el('span', { class: 'free' }, 'заавал биш')];
const callLink = (number, label = `${number} руу залгах`, cls = 'btn btn--line') => el('a', { class: cls, href: TEL[number] }, icon(ICON.phone), label);

/* ---------- Сервер ---------- */
class CallError extends Error {
  constructor(code, data = {}) { super(code); this.code = code; this.data = data; }
}
async function request(headers, body, ms, stop = new AbortController()) {
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    let res;
    let data;
    try {
      res = await fetch(API, { method: 'POST', headers, body, credentials: 'omit', cache: 'no-store', signal: stop.signal });
      data = await res.json();
    } catch (_) { throw new CallError(res && res.status >= 500 ? 'server_error' : 'network'); }
    if (!res.ok || !data || data.ok !== true) throw new CallError((data && data.error) || 'server_error', data || {});
    return data;
  } finally { clearTimeout(timer); }
}
const call = (action, more = {}, ms = CALL_MS) => request({ 'Content-Type': 'application/json' }, JSON.stringify({ action, id: S.id, token: S.token, ...more }), ms);
const sendPhoto = (p) => request({ 'Content-Type': 'image/jpeg', 'X-Consult-Id': S.id, 'X-Consult-Token': S.token, 'X-Consult-Kind': p.kind, 'X-Consult-Photo': p.id }, p.blob, PHOTO_MS, p.stop);

/* ---------- Ноорог ---------- */
/** Серверт орсон зургуудын жижиг хувилбар: сервер зургийг буцааж өгдөггүй тул зөвхөн энэ төхөөрөмжид харагдана */
const thumbs = () => Object.fromEntries(S.photos.filter((p) => p.held && p.thumb).map((p) => [p.id, [p.thumb, p.warn]]));
/** @returns {Promise<void>} */
function save() {
  clearTimeout(keepTimer);
  keepTimer = 0;
  const data = { step: S.step, answers: S.answers, thumbs: thumbs(), lost: counts((p) => !p.held && p.state !== 'drop') };
  return S.draft.save(data, Math.max(Date.now(), S.view.endMs) + DAY);
}
/** Бичиж дуусмагц хадгална */
function keep() {
  clearTimeout(keepTimer);
  keepTimer = setTimeout(save, KEEP_MS);
}
/** Илгээгдсэн: бичсэн хариулт энэ төхөөрөмжид үлдэхгүй. Илгээгээгүй зургийн жижиг хувилбар л үлдэж болно */
function forget() {
  clearTimeout(keepTimer);
  keepTimer = 0;
  S.answers = {};
  if (S.photos.length) save(); else S.draft.clear();
}
// Өөрчлөлтгүй таб хадгалахгүй: өөр табд үргэлжлүүлж бичсэнийг хуучнаараа дарахгүй
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && keepTimer) save(); });

/* ---------- Дэлгэц солих ---------- */
/** @param {Node[]} nodes @param {{ title: string, focus?: boolean }} o */
function show(nodes, { title, focus = true }) {
  root.replaceChildren(...nodes);
  root.removeAttribute('aria-busy');
  document.title = `${title} | SkinAid`;
  window.scrollTo(0, 0);
  const h = root.querySelector('h1');
  if (h && focus) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  shownAt = performance.now();
}
// «Үргэлжлүүлэх»-ийг хоёр товшвол хоёр дахь нь шинэ алхмын яг тэнд байгаа хариултыг сонгоно. Гараар дарсан (detail = 0) нь хэвээр
root.addEventListener('click', (e) => { if (e.detail > 0 && performance.now() - shownAt < CALM_MS) { e.preventDefault(); e.stopPropagation(); } }, true);
const button = (label, onclick, cls = 'btn btn--main') => el('button', { type: 'button', class: cls, click: onclick }, label);

/** Асуумж нээгдэхгүй шалтгаан: [гарчиг, тайлбар, дахин оролдох товч] */
const FAIL = {
  link: ['Холбоос дутуу байна', 'Захидал дахь «Асуумж бөглөх» товчийг дахин дарж орно уу.'],
  bad_token: ['Холбоос дутуу байна', 'Захидал дахь «Асуумж бөглөх» товчийг дахин дарж орно уу.'],
  old_link: ['Энэ холбоос хүчингүй болсон', 'И-мэйл хаяг шинэчлэгдсэн тул шинэ холбоосыг шинэ хаяг руу илгээсэн. Хамгийн сүүлд ирсэн захидлаа нээнэ үү.'],
  not_found: ['Асуумж олдсонгүй', 'Энэ үзлэгийн мэдээлэл устсан байна. Асуух зүйл байвал утсаар холбогдоно уу.'],
  not_ready: ['Асуумж түр ажиллахгүй байна', 'Хэсэг хүлээгээд дахин оролдоно уу.', 'Дахин оролдох'],
  network: ['Холбогдож чадсангүй', 'Интернэт холболтоо шалгаад дахин оролдоно уу.', 'Дахин оролдох'],
  other: ['Түр алдаа гарлаа', 'Хэсэг хүлээгээд дахин оролдоно уу.', 'Дахин оролдох'],
};
const CLOSED = {
  over: ['Асуумж хаагдсан', 'Онлайн үзлэгийн цаг өнгөрсөн тул асуумж бөглөх боломжгүй болсон.'],
  unpaid: ['Төлбөр баталгаажаагүй байна', 'Төлбөр баталгаажмагц энэ холбоосоор асуумжаа бөглөнө.', 'Дахин шалгах'],
  cancelled: ['Онлайн үзлэг цуцлагдсан', 'Энэ үзлэг цуцлагдсан тул асуумж бөглөх шаардлагагүй.'],
};
function stopScreen([title, text, again]) {
  screen = {};
  const retry = again && button(again, () => { retry.disabled = true; retry.textContent = 'Шалгаж байна…'; open(); });
  show([el('section', { class: 'end' },
    el('h1', {}, title), el('p', { class: 'lead' }, text),
    el('div', { class: 'acts' }, retry, callLink(PHONE, undefined, again ? 'btn btn--line' : 'btn btn--main')))], { title });
}
const failScreen = (code) => stopScreen(FAIL[code] ?? FAIL.other);
/** @returns {boolean} холбоос хүчингүй болсон, асуумж хаагдсан тул өөр дэлгэц рүү шилжсэн */
function ended(code) {
  if (!ENDED.has(code)) return false;
  if (keepTimer) save();                                                          // хаягаа зассан бол шинэ холбоосоор нь үргэлжилнэ
  S.photos = [];
  if (code === 'closed') open(); else failScreen(code);
  return true;
}

/** Үзлэгийн цаг, эмч */
function visitCard() {
  const a = when(S.view.startMs);
  const b = when(S.view.endMs);
  return el('div', { class: 'visit' },
    el('p', { class: 'visit__time' }, el('strong', {}, `${a.day}, ${a.week}`), ` ${a.time}–${b.time}`, el('small', {}, ' Улаанбаатарын цагаар')),
    S.view.doctor && el('p', { class: 'visit__doctor' }, `Эмч ${S.view.doctor}`));
}
const sampleBar = () => S.view.sample && el('p', { class: 'sample' }, 'Туршилтын асуумж. Захидал хэнд ч явахгүй, 24 цагийн дараа устна.');

/* ---------- Асуулт ---------- */
/** Анхааруулга: `role=alert` доторх хайрцагт орох тул гарч ирмэгц дэлгэц уншигч хэлнэ */
function alertNode(key) {
  const a = ALERTS[key];
  return el('div', { class: a.urgent ? 'warn warn--red' : 'warn' }, el('p', {}, prose(a.text)),
    a.call && callLink(a.call, undefined, a.call === '103' ? 'btn btn--red' : 'btn btn--line'));
}
/**
 * Анхааруулгыг төрүүлсэн сонголтынх нь ЯГ доор гаргана: урт жагсаалтын төгсгөлд бол утасны дэлгэцээс гадуур үлдэнэ. Аль хэдийн харагдаж
 * байгаа нь байрандаа үлдэнэ (дэлгэц үсрэхгүй).
 * @param {Set<string>} seen энэ алхмын өмнөх асуултад гарсан нь: нэг анхааруулга хоёр газар гарахгүй
 * @returns {Element[]} шинээр гарсан нь
 */
function placeAlerts(q, node, answers, seen) {
  const on = alertsFor(q, answers).filter((key) => !seen.has(key));
  for (const key of on) seen.add(key);
  const given = [].concat(answers[q.id] ?? []);
  const here = new Set();
  for (const box of node.querySelectorAll('.alerts')) {
    if (on.includes(box.dataset.key) && given.includes(box.dataset.opt)) here.add(box.dataset.key); else box.remove();
  }
  return on.filter((key) => !here.has(key)).map((key) => {
    const [code] = q.opts.find((o) => alertOf(o, answers) === key && given.includes(o[0]));
    const box = el('div', { class: 'alerts', role: 'alert', 'data-key': key, 'data-opt': code }, alertNode(key));
    const opts = node.querySelector('.opts');
    // Нэг мөрөнд байгаа «Тийм / Үгүй»-г салгахгүй
    (opts.classList.contains('opts--row') ? opts.lastElementChild : opts.querySelector(`input[value="${code}"]`).parentElement).after(box);
    return box;
  });
}
/** Зөвшөөрлийн нүдний дээр: юуг зөвшөөрч байгаа */
const ABOVE = {
  terms: () => [el('h2', {}, TERMS.title), el('ul', { class: 'dots' }, TERMS.lines.map((t) => el('li', {}, t)))],
  consent: () => [el('h2', {}, PRIVACY.title), el('dl', { class: 'facts' }, PRIVACY.lines.map(([t, d]) => el('div', {}, el('dt', {}, t), el('dd', {}, prose(d.replace(/^[а-яөү]/, (c) => c.toUpperCase()))))))],
};
/** Богино сонголтууд нэг мөрөнд, олон богино сонголт хоёр баганад, урт нь тус тусдаа мөрөнд */
function optsClass(opts) {
  const long = Math.max(...opts.map((o) => o[1].length));
  if (opts.length <= 3 && long <= 9) return 'opts opts--row';
  return opts.length >= 4 && opts.filter((o) => o[1].length > 24).length <= 2 ? 'opts opts--two' : 'opts';
}
function questionNode(q) {
  const id = `q-${q.id}`;
  const about = [q.hint && `${id}-hint`, `${id}-err`].filter(Boolean).join(' ');
  const err = el('p', { class: 'err', id: `${id}-err`, hidden: true });
  const given = S.answers[q.id];
  if (q.type === 'check') {
    const input = el('input', { type: 'checkbox', id, required: q.req, 'aria-describedby': about });
    input.checked = given === true;
    return el('div', { class: 'q q--check', 'data-q': q.id }, ABOVE[q.id] ? ABOVE[q.id]() : null, el('label', { class: 'opt opt--check' }, input, el('span', {}, q.label)), err);
  }
  const label = [q.label, !q.req && free()];
  const hint = q.hint && el('p', { class: 'hint', id: `${id}-hint` }, q.hint);
  if (q.type === 'one' || q.type === 'many') {
    const opts = q.opts.map(([code, text], i) => {
      const input = el('input', { type: q.type === 'one' ? 'radio' : 'checkbox', name: id, value: code, id: i ? null : id, required: q.type === 'one' && q.req, 'aria-describedby': about });
      input.checked = q.type === 'one' ? given === code : Array.isArray(given) && given.includes(code);
      return el('label', { class: text.length > 24 ? 'opt opt--long' : 'opt' }, input, el('span', {}, text));
    });
    const full = q.most && el('p', { class: 'hint full', role: 'status' });
    return el('fieldset', { class: q.sub ? 'q q--sub' : 'q', 'data-q': q.id }, el('legend', { class: 'q__label' }, label), hint, el('div', { class: optsClass(q.opts) }, opts), full, err);
  }
  // Уртын хязгаар `maxlength`-гүй: хуулж тавьсан бичвэр чимээгүй таслагдахгүй, алдаа нь хэлнэ (readAnswers)
  const field = q.type === 'text'
    ? el('textarea', { id, rows: q.max ? 4 : 2, spellcheck: 'false', required: q.req, 'aria-describedby': about })
    : el('input', { type: 'text', id, inputmode: q.type === 'age' ? 'numeric' : null, maxlength: q.type === 'age' ? 3 : NAME_MAX, class: q.type === 'age' ? 'short' : null, spellcheck: 'false', required: q.req, 'aria-describedby': about });
  field.value = given === undefined ? '' : String(given);
  return el('div', { class: q.sub ? 'q q--sub' : 'q', 'data-q': q.id }, el('label', { class: 'q__label', for: id }, label), hint, field, err);
}
/** Дэлгэц дээрх хариултыг уншина */
function readInput(q, node, input) {
  if (q.type === 'check') return input.checked;
  if (q.type === 'one') return node.querySelector('input:checked')?.value;
  if (q.type !== 'many') return input.value;
  // «Үгүй» гэсэн сонголт бусадтайгаа хамт тэмдэглэгдэхгүй
  const alone = q.opts.filter((o) => o[2]?.alone).map((o) => o[0]);
  const boxes = [...node.querySelectorAll('input')];
  if (input.checked) for (const b of boxes) if (b !== input && (alone.includes(input.value) || alone.includes(b.value))) b.checked = false;
  if (q.most && input.checked && boxes.filter((b) => b.checked).length > q.most) input.checked = false;
  return boxes.filter((b) => b.checked).map((b) => b.value);
}
/**
 * Дээд тоотой (`most`) асуулт: тэр тоонд хүрмэгц үлдсэн сонголт идэвхгүй болж, яаж солихыг хэлнэ. Дараагийнхыг дарахад өмнөх сонголт
 * чимээгүй арилахгүй.
 */
function capPicks(q, node) {
  const boxes = [...node.querySelectorAll('.opts input')];
  const full = boxes.filter((b) => b.checked).length >= q.most;
  for (const b of boxes) { b.disabled = full && !b.checked; b.parentElement.classList.toggle('is-off', b.disabled); }
  const note = node.querySelector('.full');
  const text = full ? q.full : '';
  if (note.textContent !== text) note.textContent = text;
}
/** Бичвэрийн талбар бичихийн хэрээр өндөрсөнө (field-sizing-гүй хөтөчид) */
function grow(field) {
  if (field.tagName !== 'TEXTAREA' || CSS.supports?.('field-sizing', 'content')) return;
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight + 2}px`;
}

/* ---------- Алхам ---------- */
const todo = (n) => (n === 1 ? 'Улаанаар тэмдэглэсэн хэсгийг бөглөнө үү.' : `Улаанаар тэмдэглэсэн ${n} хэсгийг бөглөнө үү.`);
const stepOf = (id) => STEPS.find((s) => s.id === id);
/** Урагшлах, буцах боломжтой алхмууд (батга сонгосон үед л «Батганы тухай» орно) */
const stepsNow = () => readAnswers(S.answers).steps;

/**
 * Алхам руу шилжинэ. Утасны «буцах» товч өмнөх алхам руу буцдаг байхын тулд алхам бүр хөтчийн түүхэнд орно; `from` = түүхэнд өмнө нь
 * байгаа алхам, `n` = хуудас нээгдсэнээс хойш хэд дэх бичлэг.
 */
const deep = () => (history.state && history.state.n) || 0;
const push = (step, from) => history.pushState({ step, from, n: deep() + 1 }, '');
/** @param {string} id @param {{ id: string, text: string }[]} [errors] тэр алхам дээр сервер олсон алдаа */
function go(id, errors) {
  push(id, S.step);
  S.step = id;
  keep();
  stepScreen({ errors });
}
function back() {
  const steps = stepsNow();
  const prev = steps[steps.indexOf(S.step) - 1];
  if (!prev) return;
  if (history.state && history.state.step === S.step && history.state.from === prev) history.back(); else go(prev);
}
window.addEventListener('popstate', (e) => {
  if (!S.view || S.view.state !== 'open') return;
  const id = e.state && e.state.step;
  if (!id || id === S.step) return;
  if (S.busy) { push(S.step, id); return; }                                      // илгээж байна: энэ алхамдаа үлдэнэ
  if (!stepsNow().includes(id)) return;
  S.step = id;
  keep();
  stepScreen();
});

/** @param {{ focus?: boolean, errors?: { id: string, text: string }[], note?: string }} [o] */
function stepScreen({ focus = true, errors = [], note = '' } = {}) {
  const step = stepOf(S.step);
  S.errors = new Map(errors.map((e) => [e.id, e.text]));                          // өмнөх алхмын алдаа энд тоологдохгүй
  const nodes = new Map(step.ask.map((q) => [q.id, questionNode(q)]));
  const list = el('div', { class: 'qs' });
  const sum = el('p', { class: 'sum', role: 'alert' });
  const next = el('button', { type: 'submit', class: 'btn btn--main' });
  const bar = el('div', { class: 'bar', role: 'img' });
  const count = el('span', { class: 'count', 'aria-hidden': 'true' });
  const last = step.id === 'photos';
  const need = el('p', { class: 'hint' });
  let ageTimer = 0;
  const form = el('form', { class: 'step', novalidate: true, autocomplete: 'off' },
    step.id === STEPS[0].id ? null : el('button', { type: 'button', class: 'back', click: back }, icon(ICON.back), 'Буцах'),
    el('div', { class: 'where' }, bar, count),
    el('h1', {}, step.title),
    step.id === STEPS[0].id && intro(),
    last && (S.answers.where ?? []).includes('private') && el('div', { class: 'alerts' }, alertNode('private')),
    list,
    last && photoPart(need),
    sum,
    el('div', { class: 'acts' }, next));

  /** Одоогийн хариултаар: аль асуулт гарах, анхааруулга, алхмын тоо, зассан алдаа. `fresh` = шинээр гарсан анхааруулга */
  function refresh() {
    const r = readAnswers(S.answers);
    const fresh = [];
    const seen = new Set();
    let at = list.firstElementChild;
    for (const q of step.ask) {
      const n = nodes.get(q.id);
      if (!shows(q, r.answers)) {
        if (n === at) at = n.nextElementSibling;
        n.remove();
        S.errors.delete(q.id);
        continue;
      }
      if (n === at) at = n.nextElementSibling; else list.insertBefore(n, at);
      if (q.opts) fresh.push(...placeAlerts(q, n, r.answers, seen));
      if (q.most) capPicks(q, n);
      // `noPhoto`: чагтлах, эсвэл зургаа оруулах хоёрын аль нэгээр алдаа нь арилна
      if (q.id === 'noPhoto' ? !lacking(r.answers) : !r.errors.some((e) => e.id === q.id)) S.errors.delete(q.id);
      const err = n.querySelector('.err');
      const text = S.errors.get(q.id) ?? '';
      if (err.textContent !== text) err.textContent = text;
      err.hidden = !text;
      n.classList.toggle('q--bad', Boolean(text));
      for (const input of n.querySelectorAll('input, textarea')) if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
    const i = r.steps.indexOf(step.id);
    if (bar.childElementCount !== r.steps.length) bar.replaceChildren(...r.steps.map((_, k) => el('i', { class: k <= i ? 'on' : null })));
    bar.setAttribute('aria-label', `${r.steps.length} алхмын ${i + 1}-р алхам`);
    count.textContent = `${i + 1} / ${r.steps.length}`;
    if (!S.errors.size && sum.dataset.for === 'answers') say('');
    need.textContent = r.answers.noPhoto ? 'Зураг шаардлагагүй. Биеийн өөр хэсгийн зураг байвал оруулж болно.'
      : `${(r.answers.where ?? []).includes('private') ? 'Биеийн өөр хэсгийн зураг: доод' : 'Доод'} тал нь ${PHOTO.min}, дээд тал нь ${PHOTO.max.skin} зураг.`;
    return { ...r, fresh };
  }
  const say = (text, about = '') => { sum.textContent = text; sum.dataset.for = about; };
  /** Асуултын яг дараах үргэлжлэл асуултууд (`sub`) */
  const followers = (q) => { const list = []; for (let i = step.ask.indexOf(q) + 1; i < step.ask.length && step.ask[i].sub; i += 1) list.push(nodes.get(step.ask[i].id)); return list; };
  const shown = (x) => x.isConnected && x.textContent !== '';
  const label = (text = last ? 'Асуумж илгээх' : 'Үргэлжлүүлэх', off = false) => { next.replaceChildren(text); next.disabled = off; next.toggleAttribute('data-busy', off); };
  /** Алдааг тэмдэглээд эхнийх рүү нь аваачна. @returns {boolean} алдаагүй бол true */
  function check(errors) {
    S.errors = new Map(errors.map((e) => [e.id, e.text]));
    refresh();
    if (!errors.length) return true;
    say(todo(errors.length), 'answers');
    const n = nodes.get(errors[0].id);
    n.scrollIntoView({ block: 'center' });
    n.querySelector('input, textarea').focus({ preventScroll: true });
    return false;
  }
  form.addEventListener('input', (e) => {
    const n = e.target.closest('[data-q]');
    const q = n && step.ask.find((x) => x.id === n.dataset.q);
    if (!q) return;
    S.answers[q.id] = readInput(q, n, e.target);
    grow(e.target);
    if (sum.dataset.for !== 'answers') say('');
    keep();
    clearTimeout(ageTimer);
    if (q.type === 'age' && /^\s*\d\s*$/.test(e.target.value)) { ageTimer = setTimeout(refresh, AGE_MS); return; }
    // Сонголтоос болж яг доор нь шинээр гарах зүйл (үргэлжлэл асуулт, дээд тоонд хүрснийг хэлэх мөр): утасны дэлгэцээс гадуур үлдэхгүй
    const below = q.opts ? [...followers(q), n.querySelector('.full')].filter(Boolean) : [];
    const before = below.map(shown);
    const { fresh } = refresh();
    // Өмнөх хариултаа өөрчлөхөд доорх асуултад гарсан анхааруулга руу хуудсыг үсэргэхгүй: доош уншихад нь замд нь байна
    (fresh.find((a) => n.contains(a)) ?? below.find((x, i) => !before[i] && shown(x)))?.scrollIntoView({ block: 'nearest' });
  });
  form.addEventListener('change', (e) => { if (e.target.id === 'q-age') { clearTimeout(ageTimer); refresh(); } });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(ageTimer);
    say('');
    const { errors: found, steps } = refresh();
    if (!check(found.filter((x) => x.step === step.id))) return;
    if (last) once(submit); else go(steps[steps.indexOf(step.id) + 1]);
  });

  label();
  refresh();
  if (S.errors.size) say(todo(S.errors.size), 'answers');
  screen = {
    say, label,
    /** Зураг дутуу: нууц эрхтэн орчмыг мөн сонгосон бол чагтлах нүд рүү, бусад үед зургийн хэсэг рүү нь аваачна */
    lack: (text) => { if (nodes.get('noPhoto').isConnected) check([{ id: 'noPhoto', text }]); else tell('skin', text, 'center'); },
    painted: () => { if (S.errors.has('noPhoto')) refresh(); },
  };
  show([sampleBar(), note && el('p', { class: 'note', role: 'status' }, note), form, last ? null : keptLine()].filter(Boolean), { title: step.title, focus });
  for (const t of form.querySelectorAll('textarea')) grow(t);
  paintPhotos();
  if (last) tellLost();
}
const keptLine = () => el('p', { class: 'kept' }, S.draft.works ? 'Бичсэн зүйл тань энэ төхөөрөмжид түр хадгалагдана. Захидлын холбоосоороо дахин ороход үргэлжилнэ.'
  : 'Энэ хөтөч бичсэн зүйлийг хадгалахгүй байна. Асуумжаа дуустал хуудсаа битгий хаагаарай.');

function intro() {
  return el('div', { class: 'intro' }, visitCard(),
    el('p', { class: 'lead' }, 'Асуумж бөглөхөд 5–10 минут орно. Төгсгөлд нь арьсныхаа зургийг оруулна.'),
    el('div', { class: 'warn warn--red' }, el('p', {}, NOT_EMERGENCY), callLink('103', undefined, 'btn btn--red')));
}

/* ---------- Зураг ---------- */
const WORDS = {
  skin: { title: 'Арьсны зураг', add: 'Зураг' },
  label: { title: 'Хэрэглэж буй тос, эмийн шошго', add: 'Шошгоны зураг' },
};
const WARN = {
  dark: 'Харанхуй гарсан байна. Гэрэлтэй газар дахин аваарай.',
  blur: 'Бүдэг гарсан байж магадгүй. Тод биш бол дахин аваарай.',
};
const PHOTO_FAIL = {
  open: 'Энэ файлыг нээж чадсангүй. Өөр зураг сонгох эсвэл шинээр авна уу.',
  small: 'Зураг хэт жижиг байна. Утасныхаа камераар шинээр авна уу.',
  narrow: 'Зураг хэт урт, нарийн байна. Панорам биш, ердийн зураг авна уу.',
  bad_photo: 'Энэ зургийг хүлээж авсангүй. Өөр зураг сонгох эсвэл шинээр авна уу.',
  too_many: 'Зургийн тоо дүүрсэн байна.',
};
const touch = () => matchMedia('(pointer: coarse)').matches;
/** iPhone: jpeg гэж тодорхой хэлбэл HEIC зургаа өөрөө хөрвүүлж өгдөг. Бусад төхөөрөмжид зургийн цомог шууд нээгдэнэ */
const ACCEPT = /iP(?:hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'image/jpeg,image/png,image/webp' : 'image/*';
const of = (kind) => S.photos.filter((p) => p.kind === kind);
const boxOf = (kind) => root.querySelector(`.photos[data-kind="${kind}"]`);
/** Хэсэг нь дэлгэц дээр байгаа зургууд: харагдаж байгаа нь л тоологдож, илгээгдэнэ */
const shown = () => S.photos.filter((p) => boxOf(p.kind));
const inWork = (p) => p.state !== 'ok' && p.state !== 'fail';
/** Дахиад хэдэн зураг нэмж болох вэ: серверийн хэлсэн зайнаас хараахан хүрээгүйг нь хасна */
const left = (kind) => Math.max(0, S.view.room[kind] - of(kind).filter((p) => !p.held).length);
const counts = (ok) => Object.fromEntries(PHOTO_KINDS.map((k) => [k, of(k).filter(ok).length]));
/** Одоогийн зургаар илгээвэл юу дутуу вэ (ороогүй, хасаж байгааг тооцохгүй) */
const lacking = (answers) => photoProblem(answers, counts((p) => p.state !== 'fail' && p.state !== 'drop'));

const newPhoto = (o) => ({ id: '', kind: '', thumb: '', warn: '', file: null, same: '', blob: null, state: 'wait', why: '', held: false, stop: null, node: null, sig: '', ...o });
/** Серверт байгаа, илгээгээгүй зургууд */
const fromServer = (small) => S.view.photos.map((p) => newPhoto({ ...p, thumb: small[p.id]?.[0] ?? '', warn: small[p.id]?.[1] ?? '', state: 'ok', held: true }));
const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Гурван төрлийн зургийн жишээ (зурсан) */
const FRAME = '<path class="cam" d="M3 13V6a3 3 0 0 1 3-3h7M83 3h7a3 3 0 0 1 3 3v7M93 59v7a3 3 0 0 1-3 3h-7M13 69H6a3 3 0 0 1-3-3v-7"/>';
const SHOT = {
  wide: `<svg viewBox="0 0 96 72" aria-hidden="true"><path class="skin" d="M48 11a13 13 0 0 1 13 13c0 6-2.5 10-6 13v6c10 2 21 6 23 26H18c2-20 13-24 23-26v-6c-3.5-3-6-7-6-13a13 13 0 0 1 13-13Z"/><g class="spot"><circle cx="53" cy="27" r="1.9"/><circle cx="56" cy="31" r="1.4"/><circle cx="51.5" cy="32" r="1.5"/></g>${FRAME}</svg>`,
  close: `<svg viewBox="0 0 96 72" aria-hidden="true"><path class="skin" d="M3 3h90v66H3z"/><g class="spot"><circle cx="38" cy="38" r="11"/><circle cx="62" cy="26" r="7"/><circle cx="64" cy="50" r="8.5"/></g>${FRAME}</svg>`,
  side: `<svg viewBox="0 0 96 72" aria-hidden="true"><path class="skin" d="M16 72V26a10 10 0 0 1 20 0v46ZM60 72V26a10 10 0 0 1 20 0v46Z"/><g class="spot"><circle cx="24" cy="36" r="3"/><circle cx="30" cy="43" r="2.4"/><circle cx="23" cy="50" r="2.2"/></g>${FRAME}</svg>`,
};
const shots = () => el('ul', { class: 'shots' }, PHOTO_SETS.map((s) => el('li', {}, svg(SHOT[s.id]), el('strong', {}, s.title), el('span', {}, s.text))));
const guide = () => el('details', { class: 'guide' }, el('summary', {}, 'Тод зураг авах зөвлөгөө'), el('ul', { class: 'dots' }, PHOTO_GUIDE.map((t) => el('li', {}, t))));

/** Камер, цомог нээх товчнууд. Жинхэнэ <input type=file> нь товч дотроо: гар, дэлгэц уншигчаар мөн ажиллана */
function pickers(kind) {
  const pick = (label, d, main, props) => {
    const input = el('input', { type: 'file', accept: ACCEPT, class: 'sr', ...props });
    input.addEventListener('change', () => { add(kind, [...input.files]); input.value = ''; });
    return el('label', { class: main ? 'btn btn--tint' : 'btn btn--line' }, input, icon(d), el('span', {}, label));
  };
  const word = WORDS[kind].add;
  return el('div', { class: 'picks' }, touch()
    ? [pick(`${word} авах`, ICON.camera, true, { capture: 'environment' }), pick('Цомгоос сонгох', ICON.album, false, { multiple: true })]
    : pick(`${word} сонгох`, ICON.album, true, { multiple: true }));
}
/** Нэг төрлийн зургийн хэсэг: жагсаалт, товч, тоо. Арьсны зураг авах газар бүрт NO_PRIVATE: холбоостой хүн хариултыг таахгүй */
const photoBox = (kind, hint) => el('section', { class: 'photos', 'data-kind': kind, 'aria-labelledby': `ph-${kind}` },
  el('h2', { id: `ph-${kind}` }, WORDS[kind].title, kind === 'label' && free()),
  hint, kind === 'skin' && el('p', { class: 'hint' }, NO_PRIVATE),
  el('ul', { class: 'ph' }), el('p', { class: 'ph__note', role: 'status' }), el('p', { class: 'err', role: 'alert', hidden: true }), pickers(kind));

function photoPart(need) {
  const { answers } = readAnswers(S.answers);
  const label = photoBox('label', el('p', { class: 'hint' }, 'Нэрийг нь мэдэхгүй тос, эм байвал шошгыг нь авна.'));
  if (privateOnly(answers)) return el('div', {}, el('p', { class: 'lead' }, 'Арьсны зураг шаардлагагүй. Асуумжаа ингээд илгээж болно.'), label);
  return el('div', {},
    el('p', { class: 'lead' }, 'Өдрийн гэрэлд, ойроос, тод аваарай. Эмч зургаар тань урьдчилан танилцана.'),
    shots(), (answers.where ?? []).includes('face') && el('p', { class: 'note' }, FACE_SET), guide(),
    photoBox('skin', need), label);
}
/**
 * Зурагтай холбоотой мэдээг тэр хэсэг дотор нь бичнэ: хуудасны доод талын мөр дэлгэцээс гадуур байж болно.
 * @param {'nearest'|'center'} [block] хаана харагдахаар гүйлгэх
 */
function tell(kind, text, block = 'nearest') {
  for (const box of root.querySelectorAll('.photos')) {
    const err = box.querySelector('.err');
    err.textContent = box.dataset.kind === kind ? text : '';
    err.hidden = !err.textContent;
    if (err.textContent) err.scrollIntoView({ block });
  }
}
/** Дахин ачаалахаас өмнө сонгосон ч орж амжаагүй зураг алга болсныг хэлнэ */
function tellLost() {
  const kinds = PHOTO_KINDS.filter((k) => S.lost[k] > 0 && boxOf(k));
  if (!kinds.length) return;
  tell(kinds[0], `Өмнө сонгосон ${kinds.reduce((n, k) => n + S.lost[k], 0)} зураг орж амжаагүй. Дахин сонгоно уу.`);
  S.lost = {};
  keep();
}

function photoItem(p, n) {
  const name = `${WORDS[p.kind].add} ${n}`;
  const state = {
    wait: 'Хүлээж байна', work: 'Бэлтгэж байна', send: 'Оруулж байна', drop: 'Хасаж байна', ok: '',
    fail: PHOTO_FAIL[p.why] ?? `Орсонгүй. ${later(p.why)}`,
  }[p.state];
  return el('li', { class: `ph__i ph__i--${p.state}` },
    el('div', { class: 'ph__pic' }, p.thumb ? el('img', { src: p.thumb, alt: name }) : el('span', { class: 'ph__blank' }, p.state === 'ok' ? 'Орсон зураг' : ''),
      p.state === 'ok' && el('span', { class: 'ph__ok' }, icon(ICON.check), el('span', { class: 'sr' }, 'Орсон'))),
    (state || (p.warn && WARN[p.warn])) && el('p', { class: p.state === 'fail' ? 'ph__text ph__text--bad' : 'ph__text' }, state || WARN[p.warn]),
    el('div', { class: 'ph__acts' },
      p.state === 'fail' && !PHOTO_FAIL[p.why] && el('button', { type: 'button', class: 'mini', click: again }, 'Дахин оролдох'),
      p.state !== 'drop' && el('button', { type: 'button', class: 'mini', 'aria-label': `${name}-ийг хасах`, click: () => drop(p) }, icon(ICON.remove), 'Хасах')));
}
/** Мөр бүрийг өөрчлөгдсөн үед нь л дахин зурна: гар, дэлгэц уншигчийн зогсож байгаа товч бусад зураг орох бүрт алга болохгүй */
function paintList(ul, list) {
  list.forEach((p, i) => {
    const sig = [p.state, p.why, p.warn, p.thumb.length, i].join();
    if (p.sig !== sig) {
      const old = p.node;
      const at = old && old.contains(document.activeElement);
      p.sig = sig;
      p.node = photoItem(p, i + 1);
      if (old) old.replaceWith(p.node);
      if (at) p.node.querySelector('.mini:last-child')?.focus({ preventScroll: true });
    }
    if (ul.children[i] !== p.node) ul.insertBefore(p.node, ul.children[i] ?? null);
  });
  while (ul.children.length > list.length) ul.lastElementChild.remove();
}
/** Зургийн жагсаалтуудыг одоогийн байдлаар зурна */
function paintPhotos() {
  for (const box of root.querySelectorAll('.photos')) {
    const { kind } = box.dataset;
    const list = of(kind);
    paintList(box.querySelector('.ph'), list);
    const ok = list.filter((p) => p.state === 'ok').length;
    const busy = list.filter(inWork).length;
    const full = left(kind) < 1;
    const go = S.view.state === 'sent' ? ' Одоо эмчид илгээнэ үү.' : '';       // нэмэлт зураг: орсон нь илгээгдсэн гэсэн үг биш
    const note = [busy ? `${busy} зураг оруулж байна…` : ok ? `${ok} зураг орсон.${go}` : '', full && !busy ? 'Нэмэх боломжгүй: зургийн тоо дүүрсэн.' : ''].filter(Boolean).join(' ');
    const at = box.querySelector('.ph__note');
    if (at.textContent !== note) at.textContent = note;
    for (const input of box.querySelectorAll('.picks input')) { input.disabled = full; input.parentElement.classList.toggle('is-off', full); }
  }
  screen.painted?.();
}

function add(kind, files) {
  if (S.busy) return;
  const known = new Set(S.photos.map((p) => p.same).filter(Boolean));
  const fresh = files.filter((f) => !known.has(`${f.name}|${f.size}|${f.lastModified}`));
  const take = fresh.slice(0, left(kind));
  for (const f of take) S.photos.push(newPhoto({ id: newId(), kind, file: f, same: `${f.name}|${f.size}|${f.lastModified}` }));
  paintPhotos();
  screen.say('');
  tell(kind, take.length < fresh.length ? `${fresh.length - take.length} зургийг авсангүй: зургийн тоо дүүрсэн.` : fresh.length < files.length ? 'Энэ зургийг аль хэдийн оруулсан байна.' : '');
  keep();
  pump();
}
/** Түр шалтгаанаар ороогүй бүх зургийг нэг дор дахин оролдоно; интернэт сэргэхэд өөрөө */
function again() {
  const list = S.photos.filter((p) => p.state === 'fail' && !PHOTO_FAIL[p.why]);
  if (S.busy || !list.length) return;
  for (const p of list) p.state = 'wait';
  tell('', '');
  paintPhotos();
  pump();
}
window.addEventListener('online', again);
/** Зургуудыг НЭГ НЭГЭЭР нь бэлтгэж илгээнэ: утасны санах ой, сул сүлжээнд хамгийн найдвартай */
let pumping = null;
const waiting = () => S.photos.find((p) => p.state === 'wait');
async function uploadAll() { for (let p = waiting(); p; p = waiting()) await upload(p); }
/** @returns {Promise<void>} хүлээж буй бүх зураг (энэ хооронд нэмэгдсэн нь ч) орж, эсвэл бүтэлгүйтэж дуусахад биелнэ */
function pump() {
  if (!pumping && waiting()) pumping = uploadAll().finally(() => { pumping = null; return pump(); });
  return pumping ?? Promise.resolve();
}
/** Энэ хооронд «Хасах» дарсан бол чимээгүй зогсоно */
async function upload(p) {
  const set = (state, why = '') => { if (p.state === 'drop') return; p.state = state; p.why = why; paintPhotos(); };
  try {
    if (!p.blob) {
      set('work');
      Object.assign(p, await preparePhoto(p.file), { file: null });
    }
    set('send');
    for (let i = 0; !p.held && p.state !== 'drop'; i += 1) {
      try {
        p.stop = new AbortController();
        S.view.room = (await sendPhoto(p)).room;
        p.held = true;
      } catch (e) {
        // Хасах хүсэлт нь серверт очсон ч хариу нь ирээгүй зураг: дугаар нь хаагдсан тул шинэ дугаараар
        if (e.code === 'dropped' && !p.anew) { Object.assign(p, { anew: true, id: newId() }); continue; }
        if (!TEMPORARY.has(e.code) || i >= RETRY_MS.length) throw e;
        await new Promise((r) => setTimeout(r, RETRY_MS[i]));
      }
    }
    if (p.state === 'drop') return;
    p.blob = null;
    set('ok');
    keep();
  } catch (e) {
    if (p.state === 'drop') return;
    if (ended(e.code)) return;
    set('fail', typeof e.code === 'string' ? e.code : p.blob ? '' : 'open');
  }
}
/** Серверт очсон байж болох зургийг серверээс нь ч устгана; чадаагүй бол жагсаалтад буцааж харуулна: харагдаж байгаа нь л илгээгдэнэ */
async function drop(p) {
  if (S.busy) return;
  const title = root.querySelector(`#ph-${p.kind}`);
  const known = p.held || p.stop;
  const at = p.node.contains(document.activeElement);
  p.state = 'drop';
  p.stop?.abort();
  tell('', '');
  paintPhotos();
  if (at) { title.tabIndex = -1; title.focus({ preventScroll: true }); }        // дарсан товч нь алга болно
  if (known) {
    try {
      S.view.room = (await call('remove', { photo: p.id })).room;
    } catch (e) {
      if (ended(e.code)) return;
      Object.assign(p, { state: p.held ? 'ok' : 'fail', why: e.code });
      paintPhotos();
      tell(p.kind, `Зургийг хасаж чадсангүй. ${later(e.code)}`);
      return;
    }
  }
  S.photos = S.photos.filter((x) => x !== p);
  paintPhotos();
  keep();
}
/** @returns {boolean} ороогүй зураг байгааг хэлсэн */
function failed() {
  const bad = shown().find((p) => p.state === 'fail');
  if (bad) tell(bad.kind, 'Ороогүй зураг байна. Дахин оролдох эсвэл хасна уу.', 'center');
  return Boolean(bad);
}
/**
 * Орж буй зургуудыг дуустал хүлээнэ. Энэ хооронд үйлчлүүлэгч зургаа хасаж, өөр алхам руу буцаж болно.
 * @returns {Promise<boolean>} энэ дэлгэцдээ байгаа
 */
async function settled(mine) {
  if (shown().some(inWork)) {
    mine.label('Зураг орж дуусахыг хүлээж байна…', true);
    await pump();
    mine.label();
  }
  return screen === mine;
}

const ready = () => shown().filter((p) => p.state === 'ok').map((p) => p.id);
/** Сервер хуудсанд байгаа зургийг мэдэхгүй байсан: жагсаалтыг түүнтэй тааруулна */
function matchPhotos(form) {
  if (!form) return;
  S.view = form;
  S.photos = S.photos.filter((p) => !p.held || form.photos.some((x) => x.id === p.id));
  paintPhotos();
}

/* ---------- Илгээх ---------- */
const OLD_PAGE = 'Асуумжийн шинэ хувилбар гарсан тул илгээгдсэнгүй. Хуудсаа дахин ачаалаад дахин илгээнэ үү.';
const RELOADED = 'Асуумж шинэчлэгдсэн тул хуудсыг дахин ачааллаа. Бичсэн зүйл тань хэвээр байгаа. Асуумж хараахан илгээгдээгүй: үргэлжлүүлээд дахин илгээнэ үү.';
const EARLIER = 'Асуумж тань өмнө нь очсон байна. Түүнээс хойш өөрчилсөн зүйл эмчид очоогүй байж болно: үзлэгийн үеэр эмчдээ хэлээрэй.';

/** Хоёр дарсан ч нэг л удаа. @param {(mine: any) => Promise<void>} job */
async function once(job) {
  const mine = screen;
  if (mine.going) return;
  mine.going = true;
  tell('', '');
  mine.say('');
  try { await job(mine); } finally { mine.going = false; }
}
/**
 * Илгээнэ. Энэ хооронд хариулт, зураг, алхам өөрчлөгдөхгүй: эмчид яг харагдаж байгаа нь очно. Хариу нь ирээгүй хүсэлт серверт очсон байж
 * болох тул «дахин» гэхийн өмнө асууна.
 * @param {(form: any) => boolean} arrived серверийн хэлсэн байдлаас: очсон уу
 * @returns {Promise<{ form: any, already?: boolean, late?: boolean }>} `late` = хариу нь тасарсан ч очсон байна
 */
async function deliver(mine, action, body, arrived) {
  const lock = (on) => { S.busy = on; for (const n of root.querySelectorAll('.back, .qs, .photos')) n.toggleAttribute('inert', on); };
  lock(true);
  mine.label('Илгээж байна…', true);
  try {
    return await call(action, body);
  } catch (e) {
    const form = TEMPORARY.has(e.code) ? await call('open', {}, CHECK_MS).then((r) => r.form, () => null) : null;
    if (form && arrived(form)) return { form, late: true };
    throw e;
  } finally {
    lock(false);
    mine.label();
  }
}
/** Илгээгдээгүй шалтгааныг харуулна */
function refused(mine, e) {
  if (ended(e.code)) return;
  if (e.code === 'photos') { matchPhotos(e.data.form); tell(PHOTO_KINDS.find(boxOf), e.data.text, 'center'); return; }
  mine.say(`Илгээж чадсангүй. Оруулсан зүйл тань хэвээр байгаа. ${later(e.code)}`);
}
/** Дутуу хариулттай алхам руу нь аваачна. @returns {boolean} дутуу байсан */
function fix(errors) {
  const at = errors.find((x) => stepOf(x.step));
  if (!at) return false;
  go(at.step, errors.filter((x) => x.step === at.step));
  if (!S.errors.size) screen.say('Энэ хэсгийн хариултаа шалгаад дахин илгээнэ үү.');
  return true;
}

async function submit(mine) {
  if (fix(readAnswers(S.answers).errors)) return;                                 // хөтчийн «урагшлах» товчоор алхам алгассан
  const lack = () => { const text = lacking(readAnswers(S.answers).answers); if (text) mine.lack(text); return Boolean(text); };
  if (failed() || lack() || !await settled(mine) || failed() || lack()) return;
  const { answers } = readAnswers(S.answers);
  const photos = ready();
  const now = JSON.stringify([answers, photos]);
  let r;
  try {
    r = await deliver(mine, 'submit', { v: FORM_VERSION, answers, photos }, (form) => form.state === 'sent');
  } catch (e) {
    if (TEMPORARY.has(e.code)) S.tried.add(now);
    if (e.code === 'answers' && fix(e.data.errors ?? [])) return;
    if (e.code !== 'reload') { refused(mine, e); return; }
    if (S.draft.works) {
      await save();
      session.set(TAB_N, '1');
      if (renew(e.data.version)) return;
    }
    mine.say(OLD_PAGE);
    return;
  }
  // Очсон нь одоогийнхоос өөр байж болох уу: өөр таб, төхөөрөмжөөс илгээсэн, эсвэл хариу нь ирээгүйн дараа хариултаа зассан
  const older = (r.already && !S.tried.size) || ((r.already || r.late) && [...S.tried].some((x) => x !== now));
  S.view = r.form;
  S.alerts = urgentAlerts(answers);
  S.photos = fromServer(thumbs());
  forget();
  // Утасны «буцах» товч илгээсэн алхмууд руу биш, хуудаснаас гарна
  if (deep()) history.go(-deep());
  sentScreen({ fresh: true, note: older ? EARLIER : '' });
}

/** Асуумж ирсэн: юу болох, нэмэлт зураг. `fresh` = дөнгөж илгээсэн */
function sentScreen({ fresh = false, note = '' } = {}) {
  const { view } = S;
  const at = when(view.sent.at);
  const title = view.ask ? 'Эмч зургийг дахин авахыг хүсэж байна' : 'Асуумжийг хүлээн авлаа';
  const next = view.why === 'cancelled' ? ' Энэ үзлэг цуцлагдсан.' : view.passed ? '' : ` Эмч үзлэгийн өмнө ${view.sent.photos ? 'хариулт, зургийг' : 'хариултыг'} тань үзнэ.`;
  const say = el('p', { class: 'sum', role: 'alert' });
  const send = el('button', { type: 'button', class: 'btn btn--main', click: () => once(sendMore) });
  const words = () => (shown().length > 1 ? `${shown().length} зургийг эмчид илгээх` : 'Зургийг эмчид илгээх');
  const kinds = PHOTO_KINDS.filter((k) => (view.ask && k === 'skin') || view.room[k] > 0 || of(k).length > 0);
  const boxes = kinds.map((k) => photoBox(k));
  const acts = el('div', { class: 'send' }, say, el('div', { class: 'acts' }, send));
  const parts = () => [boxes, acts];
  /** «Илгээх» нь зурагтай сүүлийн хэсгийн яг доор: заавал биш шошгоны хэсгийн ард нуугдвал зургаа илгээсэн гэж бодоод хаадаг */
  const place = () => {
    const at = boxes[Math.max(0, kinds.map((k) => of(k).length > 0).lastIndexOf(true))];
    if (at && at.nextElementSibling !== acts) at.after(acts);
  };
  // Эмч хүссэн бол шууд нээлттэй; үгүй бол нэг мөр: асуумжаа дөнгөж дуусгасан хүнд дахин ажил нэхэхгүй. Арьсны зураг авдаггүй асуумжид
  // (асуудал нь нууц эрхтэн орчимд — forms.js room) зураг нэмэхийг огт санал болгохгүй
  const more = view.ask ? el('section', {}, shots(), guide(), parts())
    : (view.room.skin > 0 || S.photos.length > 0) && el('details', { class: 'guide more', open: S.photos.length > 0 || S.lost.skin > 0 || S.lost.label > 0 },
      el('summary', {}, 'Нэмэлт зураг илгээх'), el('div', {}, el('p', { class: 'hint' }, 'Мартсан эсвэл дахин авсан зураг байвал эндээс илгээнэ.'), parts()));
  const mine = {
    say: (t) => { say.textContent = t; },
    label: (text = words(), off = false) => { send.replaceChildren(text); send.disabled = off; send.toggleAttribute('data-busy', off); },
    // Илгээх зүйлгүй үед товч байхгүй
    painted: () => { place(); send.hidden = !shown().length; if (!mine.going) mine.label(); },
  };
  screen = mine;
  show([sampleBar(), el('section', { class: 'end' },
    !view.ask && el('span', { class: 'tick' }, icon(ICON.check)),
    el('h1', {}, title),
    note && el('p', { class: 'note', role: 'status' }, note),
    view.ask ? [view.ask.note && el('blockquote', { class: 'quote' }, view.ask.note), el('p', { class: 'lead' }, 'Доорх зааврын дагуу дахин авч, илгээнэ үү.')]
      : el('p', { class: 'lead' }, `${fresh ? 'Баярлалаа.' : `${at.day}-нд ${at.time} цагт ирсэн.`}${next}`),
    S.alerts.length > 0 && el('div', { class: 'alerts', role: 'alert' }, S.alerts.map(alertNode)),
    visitCard(),
    !view.passed && view.why !== 'cancelled' && el('p', { class: 'hint' }, 'Google Meet-ийн холбоос и-мэйлээр очсон урилгад тань бий.')), more].filter(Boolean), { title });
  paintPhotos();
  tellLost();
}
async function sendMore(mine) {
  if (failed() || !await settled(mine) || failed()) return;
  const photos = ready();
  if (!photos.length) return;
  try {
    S.view = (await deliver(mine, 'add', { photos }, (form) => form.open && !form.photos.some((p) => photos.includes(p.id)))).form;
  } catch (e) { refused(mine, e); return; }
  S.photos = fromServer(thumbs());
  forget();
  sentScreen({ note: 'Нэмэлт зургийг эмчид илгээлээ.' });
}

/* ---------- Эхлэх ---------- */
/** Хаягийн мөрөөс түлхүүрийг авч арилгана (хадгалж чадвал). Дутуу холбоос бол өмнөх үзлэгийнхийг бүү нээ */
function readLink() {
  const hash = decodeURIComponent(location.hash.slice(1));
  const m = LINK.exec(hash || session.get(TAB) || '');
  if (!m) return false;
  if (hash && session.set(TAB, hash)) history.replaceState(history.state, '', location.pathname + location.search);
  [, S.id, S.token] = m;
  return true;
}
/** Асуулт шинэчлэгдсэн: шинэ хуудсыг хувилбар бүрт НЭГ удаа татна. Бичсэнийг нь дуудахаасаа ӨМНӨ хадгална. @returns {boolean} дахин ачаалж байна */
function renew(version) {
  if (session.get(TAB_V) === version || !session.set(TAB_V, version)) return false;
  location.reload();
  return true;
}
async function open() {
  root.setAttribute('aria-busy', 'true');
  if (!S.id) {
    let ok = false;
    try { ok = readLink(); } catch (_) { /* эвдэрсэн хаяг */ }
    if (!ok) { failScreen('link'); return; }
  }
  let r;
  try {
    r = await call('open');
  } catch (e) { failScreen(e.code); return; }
  if (r.version !== FORM_VERSION && r.form.open && renew(r.version)) return;
  if (!S.draft || (r.draft && !S.draft.works)) S.draft = await openDraft(S.id, r.draft);
  S.view = r.form;
  const saved = (r.form.open && await S.draft.load()) || {};
  S.photos = fromServer(saved.thumbs ?? {});
  S.lost = saved.lost ?? {};
  const note = session.get(TAB_N) ? RELOADED : '';
  session.set(TAB_N, '');
  // Илгээсэн (өөр төхөөрөмжөөс ч) эсвэл хаагдсан: бичсэн хариулт энд үлдэхгүй
  if (r.form.state === 'sent') { forget(); sentScreen(); return; }
  if (r.form.state === 'closed') { forget(); stopScreen(CLOSED[r.form.why] ?? CLOSED.over); return; }
  if (saved.answers) S.answers = saved.answers;
  // Нэгийг сонгодог байсан асуулт хэд хэдийг сонгодог болсон бол (гол зовиур) өмнөх хувилбарт бичсэн ноорогийн хариулт алга болохгүй
  for (const q of STEPS.flatMap((s) => s.ask)) if (q.type === 'many' && typeof S.answers[q.id] === 'string') S.answers[q.id] = [S.answers[q.id]];
  // Дутуу алхмаас цааш үсрэхгүй
  const { steps, errors } = readAnswers(S.answers);
  const far = errors.length ? steps.indexOf(errors[0].step) : steps.length - 1;
  S.step = steps[Math.max(0, Math.min(far, steps.indexOf(saved.step)))];
  history.scrollRestoration = 'manual';
  history.replaceState({ step: S.step, n: deep() }, '');
  stepScreen({ focus: false, note });
}
// Өөр үзлэгийн холбоосыг энэ табд нээсэн
window.addEventListener('hashchange', () => { if (location.hash.length > 1) location.reload(); });
open();
