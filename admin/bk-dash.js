/* ==========================================================================
   SKIN AID admin — bk-dash.js: «Захиалга» хэсгийн дээд талын тойм (KPI + SVG/HTML график, хамааралгүй).
   Тооцоо: bk-dash-lib.js. Өгөгдлийг m-bookings.js paintDash()-ээр дамжуулна (realtime snapshot, амьд төлөв ирэх бүрд).
   Хугацааны сонголт (7/30/90 хоног) ба хураасан эсэхийг localStorage-д санана (нэр, утас хэзээ ч биш).
   Өнгө: Онлайн = --purple (#8752ef), Хүсэлт = #d0607e — validate_palette.js-ээр CVD/контраст шалгасан.
   ========================================================================== */
import { $, esc, msOf } from './core.js?v=2c361933';
import { ICON } from './ui.js?v=c5fa361e';
import { dayKey, liveErrorText, relTime, telHref } from './lib.js?v=ed36d419';
import { dashRows, dashStats, niceScale, weekday, addDays, payJourney, DASH_STATES, DASH_PERIODS, PAY_KINDS } from './bk-dash-lib.js?v=bba10707';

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
const DAY_TTL = 60000;   // өнөөдрийн ирцийг дахин уншуулах доод зай
const STORE = 'skinaid:bk-dash';
const LOAD_MAX = 100;   // нэг товшилтоор UB Beauty-ээс уншуулах дээд тоо (сервер 25-аар хуваана)

const nf = (n) => Math.round(n).toLocaleString('en-US');
const pct = (x) => `${Math.round(x * 100)}%`;
const md = (key) => key.slice(5);   // '2026-12-11' → '12-11'
const money = (n) => `${nf(n)}₮`;

let root = null, body = null, tip = null;
let onLoadStatus = () => {};
let onLoadDay = async () => ({ error: 'no_server' });
let day = '';            // «Өдрөөр» картын өдөр ('' = өнөөдөр)
const dayStats = new Map();   // өдөр → { at, loading, web, other | error } (зөвхөн тоо)
const dayTried = new Set();   // төлвийг нь нэг удаа автоматаар уншуулсан өдрүүд
let allCases = false;
// Утсан дээр жагсаалт гол ажил — анхдагчаар хураасан (сонголтыг санана)
let pref = { days: 30, open: !(window.matchMedia && matchMedia('(max-width: 600px)').matches) };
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
} catch (_) { /* хувийн горим, хаагдсан storage */ }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(pref)); } catch (_) { } };

/* ---------- Бүрхүүл (нэг удаа) ---------- */
const card = (key, title, extra = '', size = '') => `
  <section class="bk-card${size ? ` bk-card--${size}` : ''}" aria-labelledby="bkc-${key}">
    <div class="bk-card__head"><h3 id="bkc-${key}">${title}</h3><p class="bk-card__sub" data-sub="${key}"></p>${extra}</div>
    <div class="bk-chart" data-chart="${key}"></div>
  </section>`;
const legend = (items) => `<ul class="bk-legend" aria-hidden="true">${items.map((s) => `<li><span class="bk-key" style="background:${s.color}"></span>${esc(s.name)}</li>`).join('')}</ul>`;

export function initDash({ onLoadStatus: cb, onLoadDay: dayCb } = {}) {
  root = $('#bkDash');
  if (!root) return;
  onLoadStatus = cb || onLoadStatus;
  onLoadDay = dayCb || onLoadDay;
  root.innerHTML = `
    <div class="bk-dash__head">
      <h2 id="bkDashH">Тойм <small id="bkDashScope"></small></h2>
      <div class="bk-dash__tools">
        <div class="bk-range" role="group" aria-label="Захиалга ирсэн хугацаа">${DASH_PERIODS.map((d) =>
          `<button type="button" class="chip" data-days="${d}" aria-pressed="${d === pref.days}">${d} хоног</button>`).join('')}</div>
        <button type="button" class="btn btn--ghost btn--sm bk-dash__toggle" aria-expanded="${pref.open}" aria-controls="bkDashBody"><span class="bk-dash__chev">${ICON.chevron}</span><span data-label>${pref.open ? 'Хураах' : 'Дэлгэх'}</span></button>
      </div>
    </div>
    <div class="bk-dash__body" id="bkDashBody"${pref.open ? '' : ' hidden'}>
      <div class="bk-kpis" id="bkKpis"></div>
      <div class="bk-dash__grid">
        ${card('day', 'Өдрөөр', `<div class="bk-daynav" role="group" aria-label="Өдөр сонгох">
          <button type="button" class="btn-icon" data-day="-1" aria-label="Өмнөх өдөр">${ICON.chevron}</button>
          <strong data-daylabel aria-live="polite"></strong>
          <button type="button" class="btn-icon" data-day="1" aria-label="Дараах өдөр">${ICON.chevron}</button>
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
      pref.days = Number(d.dataset.days); save();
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
    if (e.target.closest('[data-act="dash-load"]')) { startLoad(); return; }
    const nav = e.target.closest('[data-day]');
    if (nav) {
      const today = dayKey(Date.now());
      const next = nav.dataset.day === '0' ? today : addDays(day || today, Number(nav.dataset.day));
      if (next > addDays(today, 90) || next < addDays(today, -365)) return;
      day = next === today ? '' : next;
      draw();
      return;
    }
    if (e.target.closest('[data-act="day-reload"]')) { loadDay(day || dayKey(Date.now()), true); return; }
    if (e.target.closest('[data-act="cases-all"]')) { allCases = !allCases; draw(); const b = $('[data-act="cases-all"]', root); if (b) b.focus({ preventScroll: true }); }
  });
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
  Promise.resolve(onLoadStatus([...loadingIds])).catch(() => {}).finally(() => { loadingIds = null; draw(); });
}

/** Тухайн өдрийн ирцийн тоог UB Beauty-ээс уншина (амжилттай хариуг санах ойд; алдааг зөвхөн товчоор давтана) */
function loadDay(d, force = false) {
  const cur = dayStats.get(d);
  if (cur && (cur.loading || (!force && (cur.error || d !== dayKey(Date.now()) || Date.now() - cur.at < DAY_TTL)))) return;
  const mine = { ...(cur || {}), loading: true };
  dayStats.set(d, mine);
  Promise.resolve(onLoadDay(d)).catch((e) => ({ error: (e && e.message) || 'ub' })).then((r) => {
    if (dayStats.get(d) !== mine) return;   // энэ хооронд гарсан
    dayStats.set(d, { ...(r || { error: 'ub' }), at: Date.now() });
    draw();
  });
  if (force) draw();
}

/** m-bookings.js: snapshot, амьд төлөв ирэх бүрд (нэг frame-д нэг удаа зурна) */
export function paintDash(data) {
  input = data;
  if (!root || frame) return;
  frame = requestAnimationFrame(() => { frame = 0; draw(); });
}
export function resetDash() {
  input = null; stats = null; loadingIds = null; autoLoaded = false;
  day = ''; allCases = false; dayStats.clear(); dayTried.clear();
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
  stats = dashStats(rows, { days: pref.days, capped });
  $('#bkDashScope', root).textContent = `· ачаалсан ${nf(bookings.length)} захиалгаар`;
  const notes = [];
  if (!stats.complete) notes.push(`Ачаалсан захиалга ${pref.days} хоногийг бүрэн хамрахгүй байж болно — доорх «Цааш ачаалах»-аар хуучныг нэмнэ үү.`);
  $('#bkDashNote', root).textContent = notes.join(' ');
  if (!pref.open) return;   // хураасан үед график зурахгүй, автоматаар уншихгүй (дэлгэхэд)
  if (!autoLoaded && stats.unknownIds.length && !loadingIds) { autoLoaded = true; startLoad(); return; }   // startLoad дахин зурна
  lastW = body.clientWidth || lastW;
  drawDay();
  drawKpis(stats);
  drawDaily(stats);
  drawStatus(stats);
  drawUnpaid(stats);
  drawPay(stats);
  drawUpcoming(stats);
  drawRanked('services', stats.services, `${stats.days} хоногт`);
  drawRanked('doctors', stats.doctors, stats.noDoctor ? `${stats.days} хоногт · мэргэжилтэнгүй ${stats.noDoctor} захиалга (нөөц маягтын хүсэлт) ороогүй` : `${stats.days} хоногт`);
}

function drawKpis(s) {
  const per = `${s.days} хоногт`;
  let delta = '<span class="bk-kpi__sub">Өмнөх хугацааны өгөгдөл ачаалаагүй</span>';
  if (s.prev === 0) delta = `<span class="bk-kpi__sub">Өмнөх ${s.days} хоногт бүртгэл алга</span>`;
  else if (s.prev !== null) {
    const d = s.total - s.prev;
    const dir = d > 0 ? 'up' : d < 0 ? 'down' : 'flat';
    const word = d === 0 ? 'Өмнөх ижил хугацаатай тэнцүү' : `${d > 0 ? '+' : '−'}${nf(Math.abs(d))} өмнөх ${s.days} хоногоос (${nf(s.prev)})`;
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
  $('[data-sub="daily"]', root).textContent = `Сүүлийн ${s.days} хоног, ${s.step === 7 ? '7 хоногоор' : 'өдрөөр'} · захиалга үүссэн өдрөөр`;
  if (!s.total) { el._tip = null; el.innerHTML = '<p class="bk-empty">Энэ хугацаанд захиалга ирээгүй.</p>'; return; }
  columns(el, { cols, series: SERIES, height: 236, srCaption: `Ирсэн захиалга, сүүлийн ${s.days} хоног` });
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
  $('[data-sub="status"]', root).textContent = total ? `${s.days} хоногт ирсэн ${nf(total)} захиалга` : '';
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
      <button type="button" class="btn btn--outline btn--sm" data-act="dash-load"${busy ? ' aria-disabled="true"' : ''}>${busy ? 'Уншиж байна…' : `Төлвийг уншуулах (${nf(Math.min(ids, LOAD_MAX))})`}</button>` : ''}`;
  el._tip = (i) => {
    const k = parts[i];
    return { title: DASH_STATES[k], rows: [{ name: `${pct(s.status[k] / total)} · ${s.days} хоногт`, color: STATE_FILL[k], value: s.status[k] }], total: null };
  };
}

/** Нэг өдөр: тэр өдөр сайтаар ОРЖ ИРСЭН захиалга (үүссэн өдрөөр) ба тэр өдөр ҮЗҮҮЛЭХ цагуудын ирц (UB Beauty OS-ийн тоо) */
function drawDay() {
  const today = dayKey(Date.now());
  const d = day || today;
  const el = $('[data-chart="day"]', root);
  $('[data-daylabel]', root).textContent = `${md(d)} ${weekday(d)}`;
  const toToday = $('.bk-daynav [data-day="0"]', root);
  toToday.setAttribute('aria-pressed', String(d === today));
  loadDay(d);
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
  const s = dayStats.get(d);
  let visit;
  if (s && s.web) {
    const came = (x) => x.checked_in + x.in_progress + x.completed;
    const all = (x) => came(x) + x.waiting + x.scheduled + x.no_show + x.cancelled + x.unpaid;
    const cols = [['Ирсэн', came], ['Ирэх ёстой', (x) => x.waiting + x.scheduled], ['Ирээгүй', (x) => x.no_show], ['Цуцалсан', (x) => x.cancelled], ['Төлөөгүй', (x) => x.unpaid], ['Бүгд', all]];
    const tr = (label, f) => `<tr><th scope="row">${label}</th>${cols.map(([, g]) => `<td>${nf(f(g))}</td>`).join('')}</tr>`;
    const seen = came(s.web) + s.web.no_show;
    visit = `<div class="bk-day__scroll"><table class="bk-pay__tbl bk-day__tbl"><caption class="sr-only">${esc(d)}-нд үзүүлэх цагуудын ирц</caption>
        <thead><tr><th scope="col">Суваг</th>${cols.map(([l]) => `<th scope="col">${l}</th>`).join('')}</tr></thead>
        <tbody>${tr('Сайтаар', (g) => g(s.web))}${tr('Ресепшн, бусад', (g) => g(s.other))}${tr('Нийт', (g) => g(s.web) + g(s.other))}</tbody></table></div>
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
  const j = payJourney(input.bookings, input.getLive, msOf, { from: s.start, to: s.today });
  const failed = j.recovered + j.waiting + j.lost;
  $('[data-sub="unpaid"]', root).textContent = `${s.days} хоногт · ижил утастай захиалгыг нэг хүнээр тооцов${j.unread ? ` · төлөв уншаагүй ${nf(j.unread)} ороогүй` : ''}`;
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
  $('[data-sub="pay"]', root).textContent = `${s.days} хоногт ирсэн захиалгаар · UB Beauty-ээр онлайнаар төлсөн дүн (эмнэлэгт нэмж төлсөн ороогүй)`;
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
