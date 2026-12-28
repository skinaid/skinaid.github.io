/* ==========================================================================
   SKIN AID admin — bk-dash.js: «Захиалга» хэсгийн дээд талын тойм (KPI + SVG/HTML график, хамааралгүй).
   Тооцоо: bk-dash-lib.js. Өгөгдлийг m-bookings.js paintDash()-ээр дамжуулна (realtime snapshot, амьд төлөв ирэх бүрд).
   Хугацааны сонголт (7/30/90 хоног, сараар) ба хураасан эсэхийг localStorage-д санана (нэр, утас хэзээ ч биш).
   Өнгө: Онлайн = --purple (#8752ef), Хүсэлт = #d0607e — validate_palette.js-ээр CVD/контраст шалгасан.
   ========================================================================== */
import { $, esc, msOf } from './core.js?v=2c361933';
import { ICON } from './ui.js?v=c5fa361e';
import { dayKey, liveErrorText, relTime, telHref } from './lib.js?v=ed36d419';
import { dashRows, dashStats, niceScale, weekday, addDays, addMonths, monthName, payJourney, DASH_STATES, DASH_PERIODS, PAY_KINDS } from './bk-dash-lib.js?v=b11443a0';

const SERIES = [
  { key: 'online', name: 'Онлайн', color: '#8752ef' },
  { key: 'web', name: 'Хүсэлт', color: '#d0607e' },
];
const ONE = '#8752ef';
// Төлвийн өнгө (статусын утгатай; блок дотор хувь бичнэ — бичвэрийн өнгө тус бүрийн контрастаар)
const STATE_FILL = { confirmed: '#23845a', pending: '#e0a83a', expired: '#a9583f', cancelled: '#b9b2c2', unknown: '#ebe7f0' };
const STATE_INK = { confirmed: '#fff', pending: '#1e1726', expired: '#fff', cancelled: '#1e1726', unknown: '#4a4356' };
const STATE_ORDER = ['confirmed', 'pending', 'expired', 'cancelled', 'unknown'];
// Төлбөрийн бүлгийн өнгө (төлөвийн өнгөтэй уялдана: төлсөн = ногоон, анхаарах = шар, алдсан = хүрэн/саарал)
const PAY_FILL = { paid: '#23845a', refund: '#e0a83a', refunded: '#d6cfe0', waiting: '#f0d9a8', expired: '#a9583f', unpaid: '#b9b2c2', free: '#9ccbb3' };
const OS_BOOKINGS = 'https://os.ubbeauty.mn/clinic/bookings';
const OS_CALENDAR = 'https://os.ubbeauty.mn/clinic/appointments?view=day&date=';
const CASES = 8;         // эргэн холбогдох жагсаалтын анх харагдах мөр
const RECORD_SINCE = '2026-12-04';   // онлайн захиалгын хуулбар энэ өдрөөс бүртгэгдэж эхэлсэн (UB Beauty-ийн ирц өмнөх өдрүүдэд ч бий)
const SETTLE_MS = 300;   // сумыг дараалан дарахад энэ хугацаанд тогтсон өдрийг л уншина
const DAY_TTL = 60000;   // өнөөдрийн ирцийг дахин уншуулах доод зай
const STORE = 'skinaid:bk-dash';
const LOAD_MAX = 100;   // нэг удаад UB Beauty-ээс уншуулах дээд тоо (сервер 25-аар хуваана)

const nf = (n) => Math.round(n).toLocaleString('en-US');
const pct = (x) => `${Math.round(x * 100)}%`;
const md = (key) => key.slice(5);   // '2026-12-11' → '12-11'
const money = (n) => `${nf(n)}₮`;

let root = null, body = null, tip = null;
let onLoadStatus = () => {};
let onLoadVisits = async () => ({ error: 'no_server' });
let onNeedMore = () => false;
let day = '';            // «Өдрөөр» картын өдөр ('' = өнөөдөр)
const visits = new Map();     // өдөр ('YYYY-MM-DD') эсвэл сар ('YYYY-MM') → { at, loading, web, other, days? | error } (зөвхөн тоо)
const waiting = {};           // { day, month } → { key, timer }: сумыг хурдан дарахад зөвхөн зогссон өдөр / сарыг уншина
const dayTried = new Set();   // төлвийг нь нэг удаа автоматаар уншуулсан өдрүүд
let allCases = false;
let loadAll = false;     // уншаагүй төлвийг 100-аар дуустал нь уншуулна (сар сонгосон эсвэл товч дарсан)
const thisMonth = () => dayKey(Date.now()).slice(0, 7);
// Утсан дээр жагсаалт гол ажил — анхдагчаар хураасан (сонголтыг санана)
let month = '';          // сонгосон сар ('YYYY-MM'); '' = сүүлийн N хоног
let pref = { days: 30, byMonth: false, open: !(window.matchMedia && matchMedia('(max-width: 600px)').matches) };
let input = null;        // сүүлд ирсэн өгөгдөл
let stats = null;
let frame = 0;
let lastW = 0;
let loadingIds = null;   // «Төлөв уншуулах» дарсан, хариу хүлээж буй дугаарууд
let autoLoaded = false;  // нэвтрэлт тутамд нэг удаа хугацааны уншаагүй төлвийг автоматаар уншина (төлбөрийн дүн бүрэн байхын тулд)

try {
  const s = JSON.parse(localStorage.getItem(STORE) || '{}');
  if (DASH_PERIODS.includes(s.days)) pref.days = s.days;
  if (typeof s.open === 'boolean') pref.open = s.open;
  if (s.byMonth === true) pref.byMonth = true;
} catch (_) { /* хувийн горим, хаагдсан storage */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(pref)); } catch (_) { } };

/* ---------- Бүрхүүл (нэг удаа) ---------- */
const card = (key, title, extra = '', size = '') => `
  <section class="bk-card${size ? ` bk-card--${size}` : ''}" aria-labelledby="bkc-${key}">
    <div class="bk-card__head"><h3 id="bkc-${key}">${title}</h3><p class="bk-card__sub" data-sub="${key}"></p>${extra}</div>
    <div class="bk-chart" data-chart="${key}"></div>
  </section>`;
const legend = (items) => `<ul class="bk-legend" aria-hidden="true">${items.map((s) => `<li><span class="bk-key" style="background:${s.color}"></span>${esc(s.name)}</li>`).join('')}</ul>`;

export function initDash({ onLoadStatus: cb, onLoadVisits: visitsCb, onNeedMore: moreCb } = {}) {
  root = $('#bkDash');
  if (!root) return;
  onLoadStatus = cb || onLoadStatus;
  onLoadVisits = visitsCb || onLoadVisits;
  onNeedMore = moreCb || onNeedMore;
  if (pref.byMonth) { month = thisMonth(); loadAll = true; }
  root.innerHTML = `
    <div class="bk-dash__head">
      <h2 id="bkDashH">Тойм <small id="bkDashScope"></small></h2>
      <div class="bk-dash__tools">
        <div class="bk-range" role="group" aria-label="Захиалга ирсэн хугацаа">${DASH_PERIODS.map((d) =>
          `<button type="button" class="chip" data-days="${d}" aria-pressed="${!month && d === pref.days}">${d} хоног</button>`).join('')}
          <button type="button" class="chip" data-days="month" aria-pressed="${Boolean(month)}">Сараар</button></div>
        <div class="bk-daynav bk-monthnav" role="group" aria-label="Сар сонгох" hidden>
          <button type="button" class="btn-icon" data-month="-1" aria-label="Өмнөх сар">${ICON.chevron}</button>
          <strong data-monthlabel aria-live="polite"></strong>
          <button type="button" class="btn-icon" data-month="1" aria-label="Дараах сар">${ICON.chevron}</button></div>
        <button type="button" class="btn btn--ghost btn--sm bk-dash__toggle" aria-expanded="${pref.open}" aria-controls="bkDashBody"><span class="bk-dash__chev">${ICON.chevron}</span><span data-label>${pref.open ? 'Хураах' : 'Дэлгэх'}</span></button>
      </div>
    </div>
    <div class="bk-dash__body" id="bkDashBody"${pref.open ? '' : ' hidden'}>
      <div class="bk-kpis" id="bkKpis"></div>
      <div class="bk-dash__grid">
        <div class="bk-monthcard" data-monthcard hidden>${card('month', 'Сарын ирц', '', 'full')}</div>
        ${card('day', 'Өдрөөр', `<div class="bk-daynav" role="group" aria-label="Өдөр сонгох">
          <button type="button" class="btn-icon" data-day="-1" aria-label="Өмнөх өдөр">${ICON.chevron}</button>
          <strong data-daylabel aria-live="polite"></strong>
          <button type="button" class="btn-icon" data-day="1" aria-label="Дараах өдөр">${ICON.chevron}</button>
          <input type="date" data-dayinput aria-label="Өдөр сонгох">
          <button type="button" class="chip" data-day="0">Өнөөдөр</button></div>`, 'full')}
        ${card('daily', 'Ирсэн захиалга', legend(SERIES), 'wide')}
        ${card('status', 'Төлөв')}
        ${card('unpaid', 'Төлбөр төлж чадаагүй хүмүүс', '', 'full')}
        ${card('pay', 'Төлбөр', '', 'full')}
        ${card('upcoming', 'Ирэх 14 хоногийн цаг')}
        ${card('services', 'Үйлчилгээгээр')}
        ${card('doctors', 'Мэргэжилтнээр')}
      </div>
      <p class="bk-dash__note" id="bkDashNote" role="status"></p>
    </div>`;
  body = $('#bkDashBody', root);
  tip = document.createElement('div');
  tip.className = 'bk-tip';
  tip.hidden = true;
  tip.setAttribute('aria-hidden', 'true');   // ижил утга хүснэгт, шошгонд бий
  document.body.appendChild(tip);

  root.addEventListener('click', (e) => {
    const d = e.target.closest('[data-days]');
    if (d) {
      pref.byMonth = d.dataset.days === 'month';
      if (pref.byMonth) month = month || thisMonth();
      else { month = ''; pref.days = Number(d.dataset.days); }
      save(); loadAll = pref.byMonth;
      root.querySelectorAll('[data-days]').forEach((b) => b.setAttribute('aria-pressed', String(b === d)));
      draw();
      return;
    }
    if (e.target.closest('.bk-dash__toggle')) {
      pref.open = !pref.open; save();
      const t = $('.bk-dash__toggle', root);
      t.setAttribute('aria-expanded', String(pref.open));
      $('[data-label]', t).textContent = pref.open ? 'Хураах' : 'Дэлгэх';
      body.hidden = !pref.open;
      if (pref.open) draw();
      return;
    }
    if (e.target.closest('[data-act="dash-load"]')) { loadAll = true; startLoad(); return; }
    const nav = e.target.closest('[data-day]');
    if (nav) { goDay(nav.dataset.day === '0' ? dayKey(Date.now()) : addDays(day || dayKey(Date.now()), Number(nav.dataset.day))); return; }
    const mon = e.target.closest('[data-month]');
    if (mon) {
      const next = addMonths(month, Number(mon.dataset.month));
      if (next > thisMonth() || next < addMonths(thisMonth(), -24)) return;
      month = next; loadAll = true;
      if (visits.get(next)?.error) visits.delete(next);
      draw();
      return;
    }
    if (e.target.closest('[data-act="day-reload"]')) { loadVisits(day || dayKey(Date.now()), true); return; }
    if (e.target.closest('[data-act="month-reload"]')) { loadVisits(month, true); return; }
    if (e.target.closest('[data-act="cases-all"]')) { allCases = !allCases; draw(); const b = $('[data-act="cases-all"]', root); if (b) b.focus({ preventScroll: true }); }
  });
  $('[data-dayinput]', root).addEventListener('change', (e) => { if (e.target.value) goDay(e.target.value); });
  // Хулганы заагчаар баганын утга (гараар: хүснэгт sr-only, тэнхлэг, шошго)
  root.addEventListener('pointermove', (e) => {
    const hit = e.target.closest('[data-i]');
    const chart = hit && hit.closest('.bk-chart');
    if (!hit || !chart || !chart._tip) { hideTip(); return; }
    showTip(chart, Number(hit.dataset.i), e.clientX, e.clientY);
  });
  root.addEventListener('pointerleave', hideTip);
  window.addEventListener('scroll', hideTip, { passive: true });
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      const w = body.clientWidth;
      if (w && Math.abs(w - lastW) > 4) { lastW = w; draw(); }
    }).observe(body);
  }
}

/** Хугацааны төлөв уншаагүй онлайн мөрийг UB Beauty-ээс уншуулна (≤ LOAD_MAX; m-bookings.js loadLive) */
function startLoad() {
  if (!stats || !stats.unknownIds.length || loadingIds) return;
  loadingIds = new Set(stats.unknownIds.slice(0, LOAD_MAX));
  draw();
  const ids = [...loadingIds];
  Promise.resolve(onLoadStatus(ids)).catch(() => {}).finally(() => {
    loadingIds = null;
    // Нэг ч төлөв уншигдаагүй (UB Beauty хариулахгүй, хязгаар) бол зогсоно — эс тэгвэл draw() төгсгөлгүй давтана. Товч үлдэнэ.
    if (!input || !ids.some((id) => { const l = input.getLive(id); return l && !l.error && !l.loading; })) loadAll = false;
    draw();
  });
}

/** «Өдрөөр» картын өдөр солих (сум, огноо сонгогч) */
function goDay(next) {
  const today = dayKey(Date.now());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || next > addDays(today, 90) || next < addDays(today, -730)) { draw(); return; }
  day = next === today ? '' : next;
  if (visits.get(next)?.error) visits.delete(next);   // өмнө уншигдаагүй өдөр рүү буцаж ирэхэд дахин оролдоно
  draw();
}

/** Өдрийн эсвэл сарын ирцийн тоог UB Beauty-ээс уншина. Амжилттай хариу санах ойд; алдааг товчоор / буцаж ирэхэд давтана */
function loadVisits(key, force = false) {
  const today = dayKey(Date.now());
  const cur = visits.get(key);
  const live = key === today || key === today.slice(0, 7);   // өнөөдөр, энэ сар өөрчлөгдсөөр байна
  if (cur && (cur.loading || (!force && (cur.error || !live || Date.now() - cur.at < DAY_TTL * (key.length === 7 ? 5 : 1))))) return;
  const slot = key.length === 7 ? 'month' : 'day';
  if (waiting[slot]) {
    if (waiting[slot].key === key && !force) return;
    clearTimeout(waiting[slot].timer);
  }
  waiting[slot] = { key, timer: setTimeout(() => { delete waiting[slot]; fetchVisits(key); }, force ? 0 : SETTLE_MS) };
}
function fetchVisits(key) {
  const mine = { ...(visits.get(key) || {}), loading: true };
  visits.set(key, mine);
  draw();
  Promise.resolve(onLoadVisits(key)).catch((e) => ({ error: (e && e.message) || 'ub' })).then((r) => {
    if (visits.get(key) !== mine) return;   // энэ хооронд гарсан
    const at = Date.now();
    visits.set(key, { ...(r || { error: 'ub' }), at });
    // Сарын хариунд өдөр бүр бий: «Өдрөөр» картад дахин хүсэлт хэрэггүй
    if (r && r.days) for (const [d, v] of Object.entries(r.days)) { const c = visits.get(d); if (!c || (!c.loading && !(c.at > at))) visits.set(d, { ...v, at }); }
    draw();
  });
}

/** m-bookings.js: snapshot, амьд төлөв ирэх бүрд (нэг frame-д нэг удаа зурна) */
export function paintDash(data) {
  input = data;
  if (!root || frame) return;
  frame = requestAnimationFrame(() => { frame = 0; draw(); });
}
export function resetDash() {
  input = null; stats = null; loadingIds = null; autoLoaded = false;
  day = ''; month = pref.byMonth ? thisMonth() : ''; allCases = false; loadAll = pref.byMonth; visits.clear(); dayTried.clear();
  Object.values(waiting).forEach((x) => clearTimeout(x.timer)); delete waiting.day; delete waiting.month;
  if (frame) { cancelAnimationFrame(frame); frame = 0; }
  hideTip();
  if (!root) return;
  $('#bkKpis', root).replaceChildren();
  root.querySelectorAll('[data-chart], [data-sub]').forEach((el) => { el.replaceChildren(); el._tip = null; });
  $('#bkDashScope', root).textContent = '';
  $('#bkDashNote', root).textContent = '';
}

/* ---------- Зурах ---------- */
function draw() {
  if (!root || !input) return;
  const { bookings, getLive, loaded, capped, error } = input;
  root.classList.toggle('is-loading', !loaded);
  if (!loaded) {
    // Дахин ачаалж буй үед өмнөх зургаа бүдгэрүүлж үлдээнэ (үсрэлтгүй); анх бол хоосон хүрээ
    $('#bkDashNote', root).textContent = error ? `Захиалга ачаалж чадсангүй: ${error}` : (stats ? '' : 'Ачаалж байна…');
    return;
  }
  const rows = dashRows(bookings, getLive, msOf);
  stats = dashStats(rows, { days: pref.days, month, capped });
  root.querySelectorAll('[data-days]').forEach((b) => b.setAttribute('aria-pressed', String(month ? b.dataset.days === 'month' : Number(b.dataset.days) === pref.days)));
  $('.bk-monthnav', root).hidden = !month;
  $('[data-monthcard]', root).hidden = !month;
  if (month) {
    $('[data-monthlabel]', root).textContent = `${month.slice(0, 4)} оны ${monthName(month)}`;
    $('[data-month="1"]', root).setAttribute('aria-disabled', String(month >= thisMonth()));
  }
  $('#bkDashScope', root).textContent = `· ачаалсан ${nf(bookings.length)} захиалгаар`;
  const notes = [];
  // Хугацааг бүрэн хамраагүй бол хуучныг өөрөө нэмж ачаална (DASH_MAX хүртэл; m-bookings.js)
  if (!stats.complete && pref.open && onNeedMore()) { $('#bkDashNote', root).textContent = 'Хуучин захиалгуудыг ачаалж байна…'; return; }
  if (!stats.complete) notes.push(`Ачаалсан захиалга ${month ? 'энэ сарыг' : `${pref.days} хоногийг`} бүрэн хамрахгүй байж болно — доорх «Цааш ачаалах»-аар хуучныг нэмнэ үү.`);
  if (month && stats.start < RECORD_SINCE) notes.push(`Онлайн захиалгын бүртгэл ${RECORD_SINCE}-нд эхэлсэн: түүнээс өмнөх нь энд ороогүй. «Сарын ирц»-д бүх өдөр орсон.`);
  $('#bkDashNote', root).textContent = notes.join(' ');
  if (!pref.open) return;   // хураасан үед график зурахгүй, автоматаар уншихгүй (дэлгэхэд)
  if ((!autoLoaded || loadAll) && stats.unknownIds.length && !loadingIds) { autoLoaded = true; startLoad(); return; }   // startLoad дахин зурна
  lastW = body.clientWidth || lastW;
  if (month) drawMonth(stats);
  drawDay();
  drawKpis(stats);
  drawDaily(stats);
  drawStatus(stats);
  drawUnpaid(stats);
  drawPay(stats);
  drawUpcoming(stats);
  drawRanked('services', stats.services, `${stats.per}`);
  drawRanked('doctors', stats.doctors, stats.noDoctor ? `${stats.per} · мэргэжилтэнгүй ${stats.noDoctor} захиалга (нөөц маягтын хүсэлт) ороогүй` : `${stats.per}`);
}

function drawKpis(s) {
  const { per } = s;
  let delta = '<span class="bk-kpi__sub">Өмнөх хугацааны өгөгдөл ачаалаагүй</span>';
  if (s.prev === 0) delta = `<span class="bk-kpi__sub">${esc(s.prevPer[0].toUpperCase() + s.prevPer.slice(1))} бүртгэл алга</span>`;
  else if (s.prev !== null) {
    const d = s.total - s.prev;
    const dir = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
    const word = d === 0 ? 'Өмнөх ижил хугацаатай тэнцүү' : `${d > 0 ? '+' : '−'}${nf(Math.abs(d))} · ${s.prevPer} ${nf(s.prev)}`;
    delta = `<span class="bk-kpi__sub bk-kpi__delta" data-dir="${dir}">${dir === 'flat' ? '' : ICON[dir]}${esc(word)}</span>`;
  }
  const unread = s.status.unknown ? ` · төлөв уншаагүй ${nf(s.status.unknown)}` : '';
  const tiles = [
    ['Ирсэн захиалга', nf(s.total), `${delta}<span class="bk-kpi__sub">Онлайн ${nf(s.online)} · хүсэлт ${nf(s.web)}</span>`, per],
    ['Баталгаажсан', nf(s.confirmed), `<span class="bk-kpi__sub">${s.total ? `Ирсэн ${nf(s.total)}-аас ${pct(s.confirmed / s.total)}${unread}` : '—'}</span>`, per],
    ['Орсон төлбөр', money(s.received), `<span class="bk-kpi__sub">${nf(s.receivedN)} захиалга онлайнаар төлсөн${loadingIds ? ' · уншиж байна…' : ''}</span>`, per],
    ['Ирэх 7 хоногийн цаг', nf(s.next7), `<span class="bk-kpi__sub">Өнөөдөр ${nf(s.upcoming[0].count)} · цуцлагдсан, төлөөгүйг тоолоогүй</span>`, ''],
    ['Төлбөр төлөөгүй', s.expiredRate === null ? '—' : pct(s.expiredRate), `<span class="bk-kpi__sub">${s.known ? `Төлөв мэдэгдэх ${nf(s.known)} захиалгын ${nf(s.status.expired)} · жинхэнэ цуцлалт ${nf(s.status.cancelled)}` : 'Төлөв уншсан захиалга алга'}</span>`, per],
  ];
  $('#bkKpis', root).innerHTML = tiles.map(([label, value, sub, scope]) => `
    <div class="bk-kpi"><span class="bk-kpi__label">${label}${scope ? ` <em>· ${scope}</em>` : ''}</span><strong class="bk-kpi__value">${value}</strong>${sub}</div>`).join('');
}

/** Босоо баганат SVG (давхарласан). cols: [{ label, values: {key: n}, title }] */
function columns(el, { cols, series, height = 176, srCaption, anchor = 'end' }) {
  const W = Math.max(260, Math.floor(el.clientWidth || 0));
  const ml = 30, mr = 6, mt = 18, mb = 24;
  const pw = W - ml - mr, ph = height - mt - mb;
  const n = cols.length;
  const totals = cols.map((c) => series.reduce((s, x) => s + (c.values[x.key] || 0), 0));
  const max = Math.max(0, ...totals);
  const { max: top, step } = niceScale(max);
  const y = (v) => mt + ph - (v / top) * ph;
  const band = pw / n;
  const bw = Math.max(2, Math.min(24, band * 0.64));
  const parts = [];
  // Тэнхлэг: нарийн шулуун хэвтээ шугам (тасархай биш), 0-ийн суурь арай тод
  for (let v = 0; v <= top; v += step) {
    parts.push(`<line class="bk-grid${v === 0 ? ' is-base' : ''}" x1="${ml}" x2="${W - mr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`);
    parts.push(`<text class="bk-tick" x="${ml - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${nf(v)}</text>`);
  }
  // X шошго: зай хүрэлцэхээр сийрэгжүүлнэ, сүүлийнх үргэлж
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / 46))));
  const labelled = new Set();
  if (anchor === 'start') for (let i = 0; i < n; i += every) labelled.add(i);
  else for (let i = n - 1; i >= 0; i -= every) labelled.add(i);
  const maxI = max > 0 ? totals.indexOf(max) : -1;
  cols.forEach((c, i) => {
    const cx = ml + band * i + band / 2;
    const x = cx - bw / 2;
    const segs = [];
    let base = mt + ph;
    const stack = series.filter((s) => c.values[s.key] > 0);
    stack.forEach((s, k) => {
      const h = (c.values[s.key] / top) * ph;
      const gap = k > 0 ? Math.min(2, h / 2) : 0;   // давхрагын хооронд 2px гадаргын зай
      const top_ = base - h;
      const hh = h - gap;
      const r = k === stack.length - 1 ? Math.min(4, bw / 2, hh) : 0;   // зөвхөн өгөгдлийн үзүүр бөөрөнхий, суурь нь шулуун
      const f = (v) => v.toFixed(1);
      const bottom = base - gap;
      segs.push(r > 0
        ? `<path fill="${s.color}" d="M${f(x)},${f(bottom)}V${f(top_ + r)}Q${f(x)},${f(top_)} ${f(x + r)},${f(top_)}H${f(x + bw - r)}Q${f(x + bw)},${f(top_)} ${f(x + bw)},${f(top_ + r)}V${f(bottom)}Z"/>`
        : `<rect fill="${s.color}" x="${f(x)}" y="${f(top_)}" width="${f(bw)}" height="${f(Math.max(0, hh))}"/>`);
      base = top_;
    });
    parts.push(`<g class="bk-col">${segs.join('')}<rect class="bk-hit" data-i="${i}" x="${(ml + band * i).toFixed(1)}" y="${mt}" width="${band.toFixed(1)}" height="${ph + mb}"/></g>`);
    if (i === maxI) parts.push(`<text class="bk-val" x="${cx.toFixed(1)}" y="${(y(max) - 5).toFixed(1)}" text-anchor="middle">${nf(max)}</text>`);
    if (labelled.has(i)) parts.push(`<text class="bk-tick" x="${cx.toFixed(1)}" y="${height - 7}" text-anchor="middle">${esc(c.label)}</text>`);
  });
  const sr = `<table class="sr-only"><caption>${esc(srCaption)}</caption><thead><tr><th scope="col">Хугацаа</th>${series.map((s) => `<th scope="col">${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${
    cols.map((c) => `<tr><th scope="row">${esc(c.title)}</th>${series.map((s) => `<td>${c.values[s.key] || 0}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  el.innerHTML = `<svg class="bk-svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}" aria-hidden="true" focusable="false">${parts.join('')}</svg>${sr}`;
  el._tip = (i) => ({ title: cols[i].title, rows: series.map((s) => ({ name: s.name, color: s.color, value: cols[i].values[s.key] || 0 })), total: series.length > 1 ? totals[i] : null });
}

function drawDaily(s) {
  const el = $('[data-chart="daily"]', root);
  const cols = s.buckets.map((b) => ({
    label: md(b.from),
    title: b.from === b.to ? `${b.from} (${weekday(b.from)})` : `${md(b.from)} – ${md(b.to)}`,
    values: { online: b.online, web: b.web },
  }));
  $('[data-sub="daily"]', root).textContent = `${month ? monthName(month) : `Сүүлийн ${s.days} хоног`}, ${s.step === 7 ? '7 хоногоор' : 'өдрөөр'} · захиалга үүссэн өдрөөр`;
  if (!s.total) { el._tip = null; el.innerHTML = '<p class="bk-empty">Энэ хугацаанд захиалга ирээгүй.</p>'; return; }
  columns(el, { cols, series: SERIES, height: 236, srCaption: `Ирсэн захиалга, ${s.per}` });
}

function drawUpcoming(s) {
  const el = $('[data-chart="upcoming"]', root);
  const cols = s.upcoming.map((u, i) => ({
    label: i === 0 ? 'Өнөөдөр' : md(u.day),
    title: `${u.day} (${i === 0 ? 'өнөөдөр' : weekday(u.day)})`,
    values: { n: u.count },
  }));
  const total = s.upcoming.reduce((a, u) => a + u.count, 0);
  $('[data-sub="upcoming"]', root).textContent = total ? `${nf(total)} цаг · үзүүлэх өдрөөр, цуцлагдсан, төлөөгүйг хассан` : '';
  if (!total) { el._tip = null; el.innerHTML = '<p class="bk-empty">Ирэх 14 хоногт цаг алга.</p>'; return; }
  columns(el, { cols, series: [{ key: 'n', name: 'Цаг', color: ONE }], height: 160, srCaption: 'Ирэх 14 хоногийн цаг, өдрөөр', anchor: 'start' });
}

function drawStatus(s) {
  const el = $('[data-chart="status"]', root);
  const total = s.total;
  $('[data-sub="status"]', root).textContent = total ? `${s.per} ирсэн ${nf(total)} захиалга` : '';
  if (!total) { el._tip = null; el.innerHTML = '<p class="bk-empty">Энэ хугацаанд захиалга ирээгүй.</p>'; return; }
  const W = Math.max(200, el.clientWidth || 0);
  const parts = STATE_ORDER.filter((k) => s.status[k] > 0);
  const blocks = parts.map((k, i) => {
    const share = s.status[k] / total;
    const label = pct(share);
    const fits = share * W >= label.length * 7.5 + 14;   // багтахгүй бол шошгогүй (утга нь доорх тайлбарт)
    return `<span class="bk-seg__b" data-i="${i}" style="flex:${s.status[k]} 1 0;background:${STATE_FILL[k]};color:${STATE_INK[k]}">${fits ? label : ''}</span>`;
  }).join('');
  const aria = parts.map((k) => `${DASH_STATES[k]} ${s.status[k]} (${pct(s.status[k] / total)})`).join(', ');
  const busy = Boolean(loadingIds);
  const ids = s.unknownIds.length;
  el.innerHTML = `
    <div class="bk-seg" role="img" aria-label="${esc(`Төлөв: ${aria}`)}">${blocks}</div>
    <ul class="bk-states">${STATE_ORDER.map((k) => `<li><span class="bk-key" style="background:${STATE_FILL[k]}"></span><span>${DASH_STATES[k]}</span><strong>${nf(s.status[k])}</strong></li>`).join('')}</ul>
    ${s.known ? `<p class="bk-card__foot">Төлөв мэдэгдэх ${nf(s.known)} захиалгын ${pct(s.expiredRate)} нь төлбөр ороогүй тул автоматаар цуцлагдсан, ${pct(s.cancelRate)} нь жинхэнэ цуцлалт.</p>` : ''}
    ${ids ? `<p class="bk-card__foot">Онлайн ${nf(ids)} захиалгын төлвийг UB Beauty-ээс хараахан уншаагүй (өнгөрсөн цагийн захиалгыг автоматаар уншдаггүй).</p>
      <button type="button" class="btn btn--outline btn--sm" data-act="dash-load"${busy ? ' aria-disabled="true"' : ''}>${busy ? 'Уншиж байна…' : `Төлвийг уншуулах (${nf(ids)})`}</button>` : ''}`;
  el._tip = (i) => {
    const k = parts[i];
    return { title: DASH_STATES[k], rows: [{ name: `${pct(s.status[k] / total)} · ${s.per}`, color: STATE_FILL[k], value: s.status[k] }], total: null };
  };
}

const came = (x) => x.checked_in + x.in_progress + x.completed;
const VISIT_COLS = [['Ирсэн', came], ['Ирэх ёстой', (x) => x.waiting + x.scheduled], ['Ирээгүй', (x) => x.no_show], ['Цуцалсан', (x) => x.cancelled], ['Төлөөгүй', (x) => x.unpaid]];
VISIT_COLS.push(['Бүгд', (x) => VISIT_COLS.slice(0, 5).reduce((a, [, f]) => a + f(x), 0)]);
function visitTable(s, caption) {
  const tr = (label, f) => `<tr><th scope="row">${label}</th>${VISIT_COLS.map(([, g]) => `<td>${nf(f(g))}</td>`).join('')}</tr>`;
  return `<div class="bk-day__scroll"><table class="bk-pay__tbl bk-day__tbl"><caption class="sr-only">${esc(caption)}</caption>
        <thead><tr><th scope="col">Суваг</th>${VISIT_COLS.map(([l]) => `<th scope="col">${l}</th>`).join('')}</tr></thead>
        <tbody>${tr('Сайтаар', (g) => g(s.web))}${tr('Ресепшн, бусад', (g) => g(s.other))}${tr('Нийт', (g) => g(s.web) + g(s.other))}</tbody></table></div>`;
}

const VISIT_SERIES = [{ key: 'came', name: 'Ирсэн', color: STATE_FILL.confirmed }, { key: 'no', name: 'Ирээгүй', color: STATE_FILL.expired }];
/** Сарын ирц: тэр сард ҮЗҮҮЛЭХ цагууд (OS «Цаг захиалга»-ын өдрүүдийн нийлбэр) */
function drawMonth(st) {
  loadVisits(month);
  const el = $('[data-chart="month"]', root);
  const s = visits.get(month);
  $('[data-sub="month"]', root).textContent = `${monthName(month)}д үзүүлэх цагууд, бүх суваг · хэзээ захиалснаас үл хамаарна`;
  el._tip = null;
  const act = el.contains(document.activeElement) ? document.activeElement.dataset.act || '' : '';
  const reload = `<button type="button" class="btn btn--ghost btn--sm" data-act="month-reload"${s && s.loading ? ' aria-disabled="true"' : ''}>${s && s.loading ? 'Уншиж байна…' : 'Шинэчлэх'}</button>`;
  if (!s || !s.web) {
    el.innerHTML = s && s.error ? `<p class="bk-empty">${esc(liveErrorText(s.error))}</p>${reload}` : '<p class="bk-empty">UB Beauty-ээс уншиж байна…</p>';
  } else {
    const yes = came(s.web) + came(s.other);
    const no = s.web.no_show + s.other.no_show;
    const share = (x) => (came(x) + x.no_show ? pct(x.no_show / (came(x) + x.no_show)) : '—');
    el.innerHTML = `<p class="bk-unpaid__sum"><strong>${nf(yes)}</strong> ирсэн, <strong>${nf(no)}</strong> ирээгүй. Ирээгүй хувь: сайтаар <strong>${share(s.web)}</strong>, ресепшн, бусад <strong>${share(s.other)}</strong>.</p>
      ${visitTable(s, `${monthName(month)}ын ирц`)}
      <div class="bk-monthchart"><h4>Өдрөөр ${legend(VISIT_SERIES)}</h4><div class="bk-chart" data-monthdays></div></div>
      <p class="bk-card__foot">Хүний биш, үзлэгийн тоо: нэг хүн хэд хэдэн удаа ирж, «Нэмэлт» үйлчилгээ тусдаа тоологдоно.</p>${reload}`;
    const cols = Object.keys(s.days).sort().filter((d) => d <= st.end).map((d) => {
      const x = s.days[d];
      return { label: md(d), title: `${d} (${weekday(d)})`, values: { came: came(x.web) + came(x.other), no: x.web.no_show + x.other.no_show } };
    });
    columns($('[data-monthdays]', el), { cols, series: VISIT_SERIES, height: 200, srCaption: `${monthName(month)}ын ирц, өдрөөр` });
  }
  if (act) $(`[data-act="${act}"]`, el)?.focus({ preventScroll: true });
}

/** Нэг өдөр: тэр өдөр сайтаар ОРЖ ИРСЭН захиалга (үүссэн өдрөөр) ба тэр өдөр ҮЗҮҮЛЭХ цагуудын ирц (UB Beauty OS-ийн тоо) */
function drawDay() {
  const today = dayKey(Date.now());
  const d = day || today;
  const el = $('[data-chart="day"]', root);
  $('[data-daylabel]', root).textContent = `${md(d)} ${weekday(d)}`;
  const toToday = $('.bk-daynav [data-day="0"]', root);
  toToday.setAttribute('aria-pressed', String(d === today));
  $('[data-dayinput]', root).value = d;
  loadVisits(d);
  const j = payJourney(input.bookings, input.getLive, msOf, { from: d, to: d });
  if (j.unread && !loadingIds && !dayTried.has(d)) {
    dayTried.add(d);
    const ids = input.bookings.filter((b) => b.ubId && dayKey(msOf(b.createdAt) || 0) === d && !input.getLive(b.ubId)).map((b) => b.ubId);
    if (ids.length) Promise.resolve(onLoadStatus(ids.slice(0, LOAD_MAX))).catch(() => {}).finally(() => draw());
  }
  const total = j.attempts + j.unread;
  const paid = j.attempts - j.unpaid - j.pending - j.cancelled;
  const line = (label, n, note = '') => `<li><span>${label}${note ? `<small>${note}</small>` : ''}</span><strong>${nf(n)}</strong></li>`;
  const oldest = input.bookings.reduce((m, b) => Math.min(m, msOf(b.createdAt) || Infinity), Infinity);
  const short = input.capped && d <= dayKey(oldest);
  const made = d > today ? '<p class="bk-empty">Энэ өдөр хараахан болоогүй.</p>'
    : short ? '<p class="bk-empty">Энэ өдрийн захиалга бүрэн ачаалагдаагүй — доорх «Цааш ачаалах»-аар нэмнэ үү.</p>'
      : `<p class="bk-day__big"><strong>${nf(total)}</strong> онлайн захиалга${j.people ? ` · ${nf(j.people)} хүн` : ''}</p>
      ${total ? `<ul class="bk-day__list">
        ${line('Баталгаажсан', paid)}
        ${j.pending ? line('Төлбөр хүлээж буй', j.pending) : ''}
        ${line('Төлбөр төлөөгүй', j.unpaid, j.unpaid ? `${nf(j.recovered)} хүн дараа нь захиалгаа баталгаажуулсан · ${nf(j.lost)} хүн алдагдсан` : '')}
        ${j.cancelled ? line('Цуцалсан', j.cancelled) : ''}
        ${j.unread ? line('Төлөв уншаагүй', j.unread) : ''}</ul>` : ''}`;
  const s = visits.get(d);
  let visit;
  if (s && s.web) {
    const seen = came(s.web) + s.web.no_show;
    visit = `${visitTable(s, `${d}-нд үзүүлэх цагуудын ирц`)}
      <p class="bk-card__foot">${seen ? `Сайтаар баталгаажсан цагийн ${pct(came(s.web) / seen)} нь ирсэн (${nf(came(s.web))}/${nf(seen)}). ` : ''}«Нэмэлт» үйлчилгээ тусдаа тоологдоно. UB Beauty-ийн «Цуцалсан» = энд «Цуцалсан» + «Төлөөгүй».</p>`;
  } else if (s && s.error) visit = `<p class="bk-empty">${esc(liveErrorText(s.error))}</p>`;
  else visit = '<p class="bk-empty">UB Beauty-ээс уншиж байна…</p>';
  el._tip = null;
  const act = el.contains(document.activeElement) ? document.activeElement.dataset.act || '' : '';
  el.innerHTML = `<div class="bk-day">
      <div><h4>Энэ өдөр сайтаар орж ирсэн</h4>${made}</div>
      <div><h4>Энэ өдөр үзүүлэх цаг <small>(хэзээ захиалснаас үл хамаарна)</small></h4>${visit}
        <div class="bk-day__act"><button type="button" class="btn btn--ghost btn--sm" data-act="day-reload"${s && s.loading ? ' aria-disabled="true"' : ''}>${s && s.loading ? 'Уншиж байна…' : 'Шинэчлэх'}</button>
        <a class="btn btn--outline btn--sm" href="${OS_CALENDAR}${d}" target="_blank" rel="noopener">UB Beauty хуанли нээх</a></div></div>
    </div>`;
  if (act) $(`[data-act="${act}"]`, el)?.focus({ preventScroll: true });
}

/** Төлбөр төлж чадаагүй: хүнээр, ямар дүн / цагт алдагддаг, хэнтэй эргэн холбогдох */
function drawUnpaid(s) {
  const el = $('[data-chart="unpaid"]', root);
  const j = payJourney(input.bookings, input.getLive, msOf, { from: s.start, to: s.end });
  const failed = j.recovered + j.waiting + j.lost;
  $('[data-sub="unpaid"]', root).textContent = `${s.per} · ижил утастай захиалгыг нэг хүнээр тооцов${j.unread ? ` · төлөв уншаагүй ${nf(j.unread)} ороогүй` : ''}`;
  el._tip = null;
  if (!failed) { el.innerHTML = '<p class="bk-empty">Төлбөр дутуу үлдсэн хүн алга.</p>'; return; }
  const rate = (title, list) => `<div><h4>${title}</h4><ul class="bk-bars">${list.filter((x) => x.n).map((x) => `
      <li><span class="bk-bars__name">${x.label}</span><span class="bk-bars__val">${pct(x.paid / x.n)} <small>${nf(x.paid)}/${nf(x.n)}</small></span>
        <span class="bk-bars__track" aria-hidden="true"><span class="bk-bars__bar" style="width:${Math.max(1.5, (x.paid / x.n) * 100).toFixed(1)}%;background:${PAY_FILL.paid}"></span></span></li>`).join('')}</ul></div>`;
  const shown = allCases ? j.cases : j.cases.slice(0, CASES);
  const rows = shown.map((c) => {
    const l = input.getLive(c.ubId) || {};   // нэр, утас зөвхөн санах ойгоос, зурах мөчид
    return `<li><span class="bk-case__who"><strong>${esc(l.name || 'Нэргүй')}</strong><small>${esc(c.service)} · сонгосон цаг ${esc(c.slot.slice(5))}${c.amount ? ` · ${money(c.amount)}` : ''}</small></span>
      <span class="bk-case__when">${esc(relTime(c.ms))}${c.tries > 1 ? `<small>${nf(c.tries)} удаа оролдсон</small>` : ''}</span>
      ${l.phone ? `<a class="btn btn--outline btn--sm" href="${telHref(l.phone)}" aria-label="${esc(l.name || 'Үйлчлүүлэгч')} руу залгах (${esc(l.phone)})">${ICON.phone} ${esc(l.phone)}</a>` : ''}</li>`;
  }).join('');
  const act = el.contains(document.activeElement);
  el.innerHTML = `<p class="bk-unpaid__sum"><strong>${nf(failed)}</strong> хүн төлбөр төлөх алхамд гацсан: <strong>${nf(j.recovered)}</strong> нь дахин захиалж баталгаажуулсан, <strong>${nf(j.lost)}</strong> нь алдагдсан${j.lostSum ? ` (${money(j.lostSum)})` : ''}${j.waiting ? `, ${nf(j.waiting)} нь одоо төлж байна` : ''}.</p>
    ${j.sameSlot ? `<p class="bk-card__foot">${nf(j.sameSlot)} хүн <strong>яг ижил үйлчилгээ, цагаа</strong> дахин захиалсан — бодлоо өөрчлөөгүй, хугацаандаа төлж амжаагүй шинж.</p>` : ''}
    <div class="bk-unpaid">${rate('Төлөлтийн хувь — дүнгээр', j.bands)}${rate('Төлөлтийн хувь — захиалсан цагаар', j.hours)}</div>
    ${j.lost ? `<h4>Эргэн холбогдох хүмүүс <small>(төлөөгүй, дараа нь ч сайтаар захиалга баталгаажуулаагүй)</small></h4><ul class="bk-cases">${rows}</ul>
    ${j.cases.length > CASES ? `<button type="button" class="btn btn--ghost btn--sm" data-act="cases-all" aria-expanded="${allCases}">${allCases ? 'Цөөлөх' : `Бүгдийг харах (${nf(j.cases.length)})`}</button>` : ''}
    <p class="bk-card__foot">Утсаар эсвэл ресепшнээр цаг авсан эсэх нь энд харагдахгүй — залгахаасаа өмнө UB Beauty-д шалгана уу.</p>` : ''}`;
  if (act) $('[data-act="cases-all"]', el)?.focus({ preventScroll: true });
}

/** Төлбөр: орсон мөнгө + бүлэг бүрийн тоо, дүн (нимгэн зурвас = дүнгийн хувь) */
function drawPay(s) {
  const el = $('[data-chart="pay"]', root);
  $('[data-sub="pay"]', root).textContent = `${s.per} ирсэн захиалгаар · UB Beauty-ээр онлайнаар төлсөн дүн (эмнэлэгт нэмж төлсөн ороогүй)`;
  el._tip = null;
  if (!s.total) { el.innerHTML = '<p class="bk-empty">Энэ хугацаанд захиалга ирээгүй.</p>'; return; }
  const kinds = Object.keys(PAY_KINDS).filter((k) => k === 'paid' || s.pay[k].n > 0);
  const inBar = kinds.filter((k) => s.pay[k].sum > 0);
  const share = (k) => (s.booked ? s.pay[k].sum / s.booked : 0);
  const bar = s.booked ? `<div class="bk-seg bk-seg--thin" role="img" aria-label="${esc(`Захиалсан нийт ${money(s.booked)}: ${inBar.map((k) => `${PAY_KINDS[k]} ${money(s.pay[k].sum)} (${pct(share(k))})`).join(', ')}`)}">${
    inBar.map((k, i) => `<span class="bk-seg__b" data-i="${i}" style="flex:${s.pay[k].sum} 1 0;background:${PAY_FILL[k]}"></span>`).join('')}</div>` : '';
  const row = (key, label, n, amount, note = '') => `<tr><th scope="row"><div class="bk-pay__k"><span class="bk-key" style="background:${key ? PAY_FILL[key] : 'transparent'}"></span><span>${label}${note ? `<small>${note}</small>` : ''}</span></div></th><td>${nf(n)}</td><td>${amount}</td></tr>`;
  const notes = {
    refund: `Мөнгө орсон — буцаан олгох эсэхийг <a href="${OS_BOOKINGS}" target="_blank" rel="noopener">UB Beauty OS</a>-д шалгана уу`,
    expired: 'Захиалгын тоогоор — нэг хүн хэд хэдэн удаа оролдсон байж болно (дээрх хэсэгт хүнээр)',
    free: 'Онлайн урьдчилгаагүй — төлбөрийг эмнэлэгт',
  };
  const rows = kinds.map((k) => row(k, PAY_KINDS[k], s.pay[k].n, k === 'free' ? '—' : money(s.pay[k].sum), notes[k] || '')).join('')
    + (s.web ? row('', 'Нөөц маягтын хүсэлт', s.web, '—', 'Онлайн төлбөргүй — эргэн холбогдож цаг тохирно') : '')
    + (s.status.unknown ? row('', 'Төлөв уншаагүй онлайн захиалга', s.status.unknown, '—', 'Дүнд ороогүй') : '');
  el.innerHTML = `
    <div class="bk-pay">
      <div class="bk-pay__sum">
        <span class="bk-pay__label">Орсон төлбөр</span>
        <strong class="bk-pay__value">${money(s.received)}</strong>
        <span class="bk-pay__sub">${nf(s.receivedN)} захиалга төлсөн${s.booked ? ` · захиалсан нийт ${money(s.booked)}-ийн ${pct(s.received / s.booked)}` : ''}</span>
        ${s.pay.refund.n ? `<span class="bk-pay__sub">Үүнээс цуцлагдсан ${nf(s.pay.refund.n)} захиалгын ${money(s.pay.refund.sum)}</span>` : ''}
      </div>
      <div class="bk-pay__detail">${bar}
        <table class="bk-pay__tbl"><caption class="sr-only">Төлбөрийн бүлгээр: захиалгын тоо, дүн</caption>
          <thead><tr><th scope="col">Бүлэг</th><th scope="col">Захиалга</th><th scope="col">Дүн</th></tr></thead>
          <tbody>${rows}</tbody></table>
      </div>
    </div>`;
  el._tip = (i) => {
    const k = inBar[i];
    return { title: PAY_KINDS[k], rows: [{ name: `${pct(share(k))} · ${nf(s.pay[k].n)} захиалга`, color: PAY_FILL[k], text: money(s.pay[k].sum) }], total: null };
  };
}

function drawRanked(key, items, sub) {
  const el = $(`[data-chart="${key}"]`, root);
  $(`[data-sub="${key}"]`, root).textContent = items.length ? sub : '';
  el._tip = null;
  if (!items.length) { el.innerHTML = '<p class="bk-empty">Энэ хугацаанд мэдээлэл алга.</p>'; return; }
  const max = Math.max(...items.map((x) => x.count));
  el.innerHTML = `<ol class="bk-bars">${items.map((x) => `
    <li${x.other ? ' class="is-other"' : ''}><span class="bk-bars__name">${esc(x.label)}</span><span class="bk-bars__val">${nf(x.count)}</span>
      <span class="bk-bars__track" aria-hidden="true"><span class="bk-bars__bar" style="width:${Math.max(1.5, (x.count / max) * 100).toFixed(1)}%;background:${x.other ? '#b9b2c2' : ONE}"></span></span></li>`).join('')}</ol>`;
}

/* ---------- Tooltip (утга эхэнд, нэр дараа; textContent) ---------- */
function showTip(chart, i, cx, cy) {
  const d = chart._tip(i);
  if (!d) { hideTip(); return; }
  tip.replaceChildren();
  const h = document.createElement('div'); h.className = 'bk-tip__t'; h.textContent = d.title; tip.appendChild(h);
  d.rows.forEach((r) => {
    const row = document.createElement('div'); row.className = 'bk-tip__r';
    const k = document.createElement('span'); k.className = 'bk-tip__k'; k.style.background = r.color;
    const v = document.createElement('strong'); v.textContent = r.text ?? nf(r.value);
    const n = document.createElement('span'); n.textContent = r.name;
    row.append(k, v, n); tip.appendChild(row);
  });
  if (d.total !== null) {
    const t = document.createElement('div'); t.className = 'bk-tip__sum'; t.textContent = `Нийт ${nf(d.total)}`; tip.appendChild(t);
  }
  chart.classList.add('is-hover');
  chart.querySelectorAll('.is-on').forEach((x) => x.classList.remove('is-on'));
  const hit = chart.querySelector(`[data-i="${i}"]`);
  (hit && (hit.closest('.bk-col') || hit)).classList.add('is-on');
  root.querySelectorAll('.bk-chart.is-hover').forEach((c) => { if (c !== chart) unHover(c); });
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = cx + 14, y = cy + 14;
  if (x + r.width > innerWidth - 8) x = cx - r.width - 14;
  if (y + r.height > innerHeight - 8) y = cy - r.height - 14;
  tip.style.left = `${Math.max(8, x)}px`; tip.style.top = `${Math.max(8, y)}px`;
}
const unHover = (c) => { c.classList.remove('is-hover'); c.querySelectorAll('.is-on').forEach((x) => x.classList.remove('is-on')); };
function hideTip() {
  if (!tip || tip.hidden) return;
  tip.hidden = true;
  root && root.querySelectorAll('.bk-chart.is-hover').forEach(unHover);
}
