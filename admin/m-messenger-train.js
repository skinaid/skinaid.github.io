/* ==========================================================================
   SKIN AID admin — Messenger AI → «Сургалт» (2-р үе шат). m-messenger.js импортолж холбоно (initTraining).
   · Туршилтын асуулт — POST /api/admin {action:'test'} (Firebase ID token): ноорогтой ижил хариу, хадгалахгүй, илгээхгүй.
   · Мэдлэг (messenger_kb: FAQ, бодлого; тусгай id «voice» = брэнд дуу хоолой) — «AI ашиглахгүй» (draft) / «AI ашигладаг»
     (published); шүүлт бүрийн доор нэг мөр тайлбар (#msKbHint).
   · Жишээ (messenger_examples: сайн/муу) — ноорогоос (exampleFromDraftAction: урьдчилан бөглөсөн засварлагч — хувийн
     мэдээллийг арилгаад хадгална) эсвэл гараар.
   · AI-д юу орж байна — POST /api/admin {action:'knowledge'} (LLM-гүй).
   · Үйлчилгээ бүрээр — мөн `knowledge`-ийн `coverage` (api/_lib/catalog-check.js): «Үйлчилгээ / Багц»-ийн мөр бүр AI-д
     хэрхэн орсон + үнэгүй шалгалт; «Турших» (асуулт бэлдэнэ), «Асуулт-хариулт» (id `s_<үйлчилгээ>_…` мэдлэг).
   · Eval — POST /api/admin eval_start → eval_chunk (6 кейс тутам) → eval_finish (бодит Claude; ≈ $2–3, өдөрт ≤ 3);
     түүх = messenger_status/evals (1 read), дэлгэрэнгүй = messenger_status/eval_<id> (1 read).
   Бичилт бүр `messenger_kb/_rev` тэмдгийг НЭГ batch-д шинэчилнэ — сервер мэдлэгийг ≤ 1 минутад дахин ачаална.
   Firestore-д ЗӨВХӨН rules-ийн зөвшөөрсөн талбар (title/body/status, userText/reply/kind/note + updatedAt/updatedBy).
   Квот: таб анх нээхэд ≤ 100 + 100 read (жишээг ноорогийн цэс аль хэдийн уншсан бол дахин уншихгүй). Бүх текстийг esc()-ээр.
   Дэд таб (#msSubTabs): «Мэдлэг» (анхдагч) · «Үйлчилгээ» · «Жишээ» · «Шалгалт» (туршилтын асуулт + AI-д юу орж байна + eval).
   Хэсгүүд DOM-д үргэлж байна (зөвхөн `hidden`) — дэд таб солиход нээлттэй маягт, явж буй eval алдагдахгүй: хадгалаагүй
   маягттай дэд таб цэгээр тэмдэглэгдэнэ, eval явж байхад `#msEvalBar` бүх табаас харагдана. Өөр хэсгийн маягт/товч руу
   аваачихын өмнө `showSubOf()` тэр дэд табыг нээнэ.
   ========================================================================== */
import { collection, query, limit, getDocs, doc, getDoc, writeBatch, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { db, $, $$, esc, fmtDate, errText, session, setStatus, msOf, DEFAULTS } from './core.js?v=2c361933';
import { dialog, snack, showErrors, clearErrors, clearFieldError, attachCounters, refreshCounters } from './ui.js?v=0c4177b0';
import {
  ROUTE_TONE, routeBadgeText, KB_LIMITS, KB_VOICE_ID, KB_VOICE_TITLE, KB_REV_ID, KB_STATUS, EX_KINDS, kbStatusLabel, exKindLabel, newKbId, newExampleId,
  exampleIdForDraft, validateKb, validateExample, exampleFromDraft, exampleState, sortKb, EXCLUDE_TEXT, usd3,
  kbBudget, exampleBudget, usd, evalWhyText, evalReasonsText, evalHandoffReasons, newServiceKbId, kbServiceId,
  claudeErrorText, evalBlockedReason, KB_FILTERS, kbFilterHint, kbMetaText, kbMatches, kbCounts, pickDirtyForm, saveHeld,
} from './messenger-lib.js?v=165d04de';
import { api, apiMsg } from './messenger-api.js?v=45dc6699';

const READ_LIMIT = 100;
const loadBox = $('#msTrLoad'), loadMsg = $('#msTrLoadMsg');
const tryForm = $('#msTryForm'), tryText = $('#ms-try'), tryDrafts = $('#ms-try-drafts'), tryBtn = $('#btnMsTry'), tryStatus = $('#msTryStatus'), tryOut = $('#msTryOut');
const kbForm = $('#msKbForm'), kbErr = $('#msKbErr'), kbTitle = $('#ms-kb-title'), kbBody = $('#ms-kb-body'), kbList = $('#msKbList'), kbMeta = $('#msKbMeta'), kbStatusEl = $('#msKbSaveStatus');
const exForm = $('#msExForm'), exErr = $('#msExErr'), exUser = $('#ms-ex-user'), exReply = $('#ms-ex-reply'), exNote = $('#ms-ex-note'), exList = $('#msExList'), exMeta = $('#msExMeta'), exStatusEl = $('#msExSaveStatus'), exPrivacy = $('#msExPrivacy');
const knowOut = $('#msKnowOut'), knowStatus = $('#msKnowStatus'), knowBtn = $('#btnMsKnow'), knowDrafts = $('#ms-know-drafts');
const btnKbNew = $('#btnMsKbNew'), btnVoice = $('#btnMsVoice'), btnExNew = $('#btnMsExNew');
const subList = $('#msSubTabs'), subTabs = $$('[role="tab"]', subList);
const kbChips = $('#msKbChips'), kbSearch = $('#msKbSearch'), kbHint = $('#msKbHint');
const evalBar = $('#msEvalBar'), evalBarText = $('#msEvalBarText');
const svcSum = $('#msSvcSum'), svcSearch = $('#msSvcSearch'), svcCat = $('#msSvcCat'), svcIssues = $('#msSvcIssues'), svcMeta = $('#msSvcMeta'), svcOut = $('#msSvcOut'), svcReload = $('#btnMsSvcReload');

/** m-messenger.js-ийн callback (таб солих, ноорогийн картын «Жишээ» мөр, хадгалаагүй өөрчлөлтийн тэмдэг) */
let deps = { selectTab: () => {}, onExamplesChange: () => {}, onDirty: () => {} };
export function initTraining(d) { deps = { ...deps, ...d }; }

const kb = new Map();          // id → { id, title, body, status, updatedAt, updatedBy }
const ex = new Map();          // id → { id, kind, userText, reply, note, updatedAt, updatedBy }
let kbReady = false, exReady = false, opened = false;
let loadingKb = null, loadingEx = null;
let kbEdit = null;             // { id, isNew, snap, opener }
let exEdit = null;             // { id, isNew, snap, opener, fromDraft }
let busy = '';                 // '' | 'kb' | 'ex' | 'del' | 'draft' — нэг удаад нэг бичилт
let trying = false, knowing = false;
let evaling = false, evalStop = false, evalHistReady = false;
let lastTry = null;            // { result, run }
let gen = 0;                   // teardown бүрт нэмэгдэнэ — гарсны дараах async үр дүнг үл тооно
const alive = (g) => g === gen && !!session.user;

/** role=status элементэд ижил текстийг дахин бичихгүй (дэлгэц уншигч давтахгүй) */
const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const busyMsg = () => snack('Өмнөх хадгалалт дуусаагүй байна — хэдэн секунд хүлээнэ үү.');
const MS = (v) => msOf(v) ?? (v instanceof Date ? v.getTime() : 0);

/* ---------- Дэд таб (WAI-ARIA tabs — m-messenger.js-ийн үндсэн табтай ижил: сум, Home/End) ---------- */
const SUB_DEFAULT = subTabs[0].dataset.sub;
function selectSub(name, focus = false) {
  const want = subTabs.some((t) => t.dataset.sub === name) ? name : SUB_DEFAULT;
  subTabs.forEach((t) => {
    const on = t.dataset.sub === want;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(`#${t.getAttribute('aria-controls')}`).hidden = !on;
    if (on && focus) t.focus();
  });
}
subList.addEventListener('click', (e) => { const t = e.target.closest('[role="tab"]'); if (t) selectSub(t.dataset.sub); });
subList.addEventListener('keydown', (e) => {
  const i = subTabs.indexOf(document.activeElement);
  if (i < 0) return;
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: subTabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  selectSub(subTabs[(next + subTabs.length) % subTabs.length].dataset.sub, true);
});
/** Элемент байгаа дэд табыг нээнэ — маягт, товч руу аваачихын ӨМНӨ (нуугдсан хэсэгт фокус, гүйлгэлт ажиллахгүй) */
function showSubOf(el) {
  const p = el && el.closest('[data-sub-panel]');
  if (p && p.hidden) selectSub(p.dataset.subPanel);
}
/** Фокус буцаах: товч өөр дэд табд байвал тэр табыг нээнэ; огт харагдахгүй (өөр үндсэн таб) бол `fallback` руу */
function focusBack(target, fallback) {
  showSubOf(target);
  if (target.offsetParent !== null) { target.focus(); return; }
  showSubOf(fallback);
  fallback.focus();
}
/** Дэд табын тэмдэг: хадгалаагүй маягт (Мэдлэг, Жишээ), явж буй eval (Шалгалт) — цэг + дэлгэц уншигчид текст */
function syncMarks() {
  const mark = { kb: kbDirty() ? 'dirty' : '', ex: exDirty() ? 'dirty' : '', check: evaling ? 'busy' : '' };
  subTabs.forEach((t) => {
    const m = mark[t.dataset.sub] || '';
    t.classList.toggle('has-dirty', m === 'dirty');
    t.classList.toggle('is-busy', m === 'busy');
    setText($('[data-mark]', t), m === 'dirty' ? ' (хадгалаагүй өөрчлөлттэй)' : m === 'busy' ? ' (eval явж байна)' : '');
  });
}
/** Маягтын төлөв өөрчлөгдсөн: дэд табын тэмдэг + цэсний цэг, хадгалах мөр (m-messenger.js) */
function onDirty() { syncMarks(); deps.onDirty(); }

/** Нээх товчнууд: ачаалагдаагүй, алдаатай, хадгалж байх үед идэвхгүй (хоосон засварлагч бодит бичлэгийг дарж бичихгүй) */
function syncOpeners() {
  btnKbNew.disabled = !kbReady || !!busy;
  btnVoice.disabled = !kbReady || !!busy;
  btnExNew.disabled = !exReady || !!busy;
}

/* ---------- Сервер (/api/admin) — admin/messenger-api.js ---------- */

/* ---------- Бичилт: баримт + мэдлэгийн тэмдэг (`_rev`) НЭГ batch-д ---------- */
const revData = () => ({ title: 'Кэшийн тэмдэг (систем)', body: new Date().toISOString(), status: 'draft', updatedAt: serverTimestamp(), updatedBy: session.user.email });
async function commitWithRev(ops) {
  const b = writeBatch(db);
  for (const [kind, ref, data] of ops) {
    if (kind === 'set') b.set(ref, data);
    else b.delete(ref);
  }
  b.set(doc(db, 'messenger_kb', KB_REV_ID), revData());
  await b.commit();
}

/* ---------- Ачаалах ---------- */
/** Баримтуудыг уншина (тэмдэг `_rev`-ийг тооцохгүй — +1); Map-ийг дуудагч generation шалгасны ДАРАА л дүүргэнэ */
async function readCol(name) {
  const snap = await getDocs(query(collection(db, name), limit(READ_LIMIT + 1)));
  return snap.docs.filter((s) => s.id !== KB_REV_ID).slice(0, READ_LIMIT).map((s) => ({ id: s.id, ...s.data() }));
}
const fill = (into, rows) => { into.clear(); rows.forEach((r) => into.set(r.id, r)); };
/** Жишээний жагсаалт (ноорогийн карт «Жишээнд орсон»-ыг харуулахад ч) — нэг удаа */
export function loadExamples() {
  if (exReady) return Promise.resolve();
  if (loadingEx) return loadingEx;
  const g = gen;
  const p = readCol('messenger_examples')
    .then((rows) => { if (!alive(g)) return; fill(ex, rows); exReady = true; renderEx(); syncOpeners(); deps.onExamplesChange(); })
    .finally(() => { if (loadingEx === p) loadingEx = null; });
  loadingEx = p;
  return p;
}
function loadKb() {
  if (kbReady) return Promise.resolve();
  if (loadingKb) return loadingKb;
  const g = gen;
  const p = readCol('messenger_kb')
    .then(async (rows) => {
      // 100-аас олон бичлэгтэй бол «Брэнд дуу хоолой» (id-аар сүүлд эрэмбэлэгддэг) жагсаалтаас гарч болно — тусад нь (1 read)
      if (rows.length >= READ_LIMIT && !rows.some((r) => r.id === KB_VOICE_ID)) {
        const v = await getDoc(doc(db, 'messenger_kb', KB_VOICE_ID));
        if (v.exists()) rows = [...rows, { id: KB_VOICE_ID, ...v.data() }];
      }
      if (!alive(g)) return; fill(kb, rows); kbReady = true; renderKb(); syncOpeners();
    })
    .finally(() => { if (loadingKb === p) loadingKb = null; });
  loadingKb = p;
  return p;
}
function load() {
  const g = gen;
  loadBox.hidden = true;
  if (!kbReady) setText(kbMeta, 'Ачаалж байна…');
  if (!exReady) setText(exMeta, 'Ачаалж байна…');
  syncOpeners();
  return Promise.all([loadKb(), loadExamples()]).catch((e) => {
    if (!alive(g)) return;
    if (!kbReady) setText(kbMeta, '');
    if (!exReady) setText(exMeta, '');
    loadMsg.textContent = `${errText(e)} Мэдлэг, жишээг уншиж чадсангүй — засварлахыг түр хаалаа.`;
    loadBox.hidden = false;
    syncOpeners();
    opened = false;
  });
}
$('#btnMsTrRetry').addEventListener('click', () => { opened = true; load(); });
/** «Сургалт» таб анх нээгдэхэд (m-messenger.js) */
export function openTraining() {
  if (opened || !session.user) return;
  opened = true;
  load();
  if (!cov) loadCoverage();
  if (!evalHistReady) loadEvalHistory();
}
/** Ноорогийн картын «Жишээ» мөр (m-messenger.js): 'none' | 'new' | 'same' | 'stale' | 'unknown' */
export const draftExampleState = (d) => (exReady ? exampleState(d, ex.get(exampleIdForDraft(d.id))) : exampleFromDraft(d) ? 'unknown' : 'none');

/* ---------- Туршилтын асуулт ---------- */
const block = (label, text, cls = '') => (text ? `<div class="ms-block ${cls}"><span class="ms-label">${esc(label)}</span><p class="ms-text">${esc(text)}</p></div>` : '');
/** Ишийн id → ойлгомжтой нэр (service:exam-1 → «Арьсны үзлэг, оношлогоо») */
function sourceLabel(id) {
  const [kind, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
  if (id === 'hours') return 'Ажлын цаг';
  if (id === 'address') return 'Хаяг';
  if (id === 'clinic') return 'Эмнэлэг';
  if (id === 'contact') return 'Холбоо барих';
  if (kind === 'service') return covName('service', rest) || (DEFAULTS.treatments || []).find((t) => t.id === rest)?.n || 'Үйлчилгээ';
  if (kind === 'package') return covName('package', rest) || (DEFAULTS.packages || []).find((t) => t.id === rest)?.name || 'Багц';
  if (kind === 'kb') return `Мэдлэг «${(kb.get(rest) || {}).title || rest}»`;
  if (kind === 'page') return `Эмчилгээний хуудас «${rest}»`;
  return id;
}
function tryHtml(r, run) {
  const l = r.labels || {};
  const tone = ROUTE_TONE[r.route] || 'muted';
  const reasons = (l.reasons || []).filter(Boolean);
  const total = Number(run.cacheReadTokens) + Number(run.inputTokens) + Number(run.cacheWriteTokens);
  const cache = run.cacheReadTokens ? ` · кэш ${Math.round((100 * Number(run.cacheReadTokens)) / Math.max(1, total))}%` : '';
  const src = (r.sourceIds || []).length ? `Ашигласан мэдлэг: ${r.sourceIds.map((id) => esc(sourceLabel(id))).join(', ')}. ` : '';
  return `<article class="ms-card" aria-labelledby="msTryResH">
    <header class="ms-card__head">
      <h3 id="msTryResH" class="ms-card__title" tabindex="-1"><span class="ms-tone ms-tone--${tone}">${esc(routeBadgeText(r))}</span> ${esc(l.intent || r.intent || '')}</h3>
      <span class="muted">${esc(usd3(run.costMicroUsd))} · ${esc(String(Math.round((Number(run.durationMs) || 0) / 100) / 10))} с${esc(cache)}</span>
    </header>
    ${block('Үйлчлүүлэгч (нууцалсан)', r.userText)}
    ${block('AI-ийн санал', r.reply, 'ms-block--ai')}
    ${block('Автомат горимд (3-р үе шат) илгээгдэх байсан', r.wouldSend, 'ms-block--send')}
    ${r.wouldSend ? '' : block('Систем хариуны доор нэмэх мөр (утас, имэйлийг AI биш, код бичнэ)', r.contact)}
    <p class="ms-why">${reasons.length ? `Шалтгаан: ${reasons.map(esc).join('; ')}. ` : ''}${typeof r.confidence === 'number' ? `AI итгэл: ${Math.round(r.confidence * 100)}%. ` : ''}${src}${r.aiReason ? `AI-ийн тайлбар: ${esc(r.aiReason)}` : ''}</p>
    <div class="actions"><button class="btn btn--outline btn--sm" type="button" data-try-ex="good">Сайн жишээ болгох</button><button class="btn btn--outline btn--sm" type="button" data-try-ex="bad">Муу жишээ болгох</button></div>
  </article>`;
}
async function runTry() {
  if (trying || !session.user) return;
  const text = tryText.value.trim();
  if (!text) {
    tryText.setAttribute('aria-invalid', 'true');
    setStatus(tryStatus, 'Үйлчлүүлэгчийн мессежийг бичнэ үү.', 'err');
    tryText.focus();
    return;
  }
  tryText.removeAttribute('aria-invalid');
  const g = gen;
  trying = true;
  // disabled биш aria-disabled: фокус товчин дээр үлдэнэ (WCAG 2.4.3)
  tryBtn.setAttribute('aria-disabled', 'true');
  setStatus(tryStatus, 'AI бичиж байна… (10–30 секунд)', '');
  tryOut.setAttribute('aria-busy', 'true');
  try {
    const j = await api('test', { text, includeDrafts: tryDrafts.checked });
    if (!alive(g)) return;
    lastTry = { result: j.result, run: j.run };
    tryOut.innerHTML = tryHtml(j.result, j.run);
    setStatus(tryStatus, `Бэлэн. Өнөөдөр ${Number(j.testsToday)}/${Number(j.testsLimit)} туршилт.`, 'ok');
    // Хүлээх зуур өөр таб/дэд таб руу шилжсэн бол мэдэгдэнэ (хариу «Шалгалт» хэсэгт үлдэнэ)
    if (tryOut.offsetParent === null) snack('Туршилтын асуултын хариу бэлэн — «Сургалт» → «Шалгалт» хэсэгт харна уу.');
    else $('#msTryResH', tryOut)?.focus();
  } catch (e) {
    if (!alive(g)) return;
    lastTry = null;
    tryOut.innerHTML = '';
    const b = e.body || {};
    const extra = b.run && b.run.costMicroUsd ? ` Зарцуулсан: ${usd3(b.run.costMicroUsd)}.` : '';
    const count = b.testsToday ? ` Өнөөдөр ${Number(b.testsToday)}/${Number(b.testsLimit)}.` : '';
    setStatus(tryStatus, `${apiMsg(e)}${extra}${count}`, 'err');
    if (tryForm.offsetParent === null) snack(`Туршилтын асуулт: ${apiMsg(e)}`, { error: true });
  } finally {
    if (alive(g)) {
      trying = false;
      tryBtn.removeAttribute('aria-disabled');
      tryOut.setAttribute('aria-busy', 'false');
    }
  }
}
attachCounters(tryForm);
tryForm.addEventListener('submit', (e) => { e.preventDefault(); runTry(); });
tryText.addEventListener('input', () => { if (tryText.hasAttribute('aria-invalid')) { tryText.removeAttribute('aria-invalid'); setStatus(tryStatus, '', ''); } });
tryOut.addEventListener('click', (e) => {
  const b = e.target.closest('[data-try-ex]');
  if (!b || !lastTry) return;
  const r = lastTry.result;
  openEx(null, { prefill: { kind: b.dataset.tryEx, userText: r.userText || '', reply: r.reply || '', note: '' }, focusEl: b.dataset.tryEx === 'bad' ? exNote : exReply, opener: b });
});

/* ---------- Үйлчилгээ бүрээр (каталог → AI) ---------- */
/** Сүүлийн `knowledge` хариуны `coverage` (api/_lib/catalog-check.js); null = ачаалаагүй */
let cov = null;
let covLoading = false;
const CHECK_TEXT = {
  hidden_leak: 'Нуусан боловч AI-д орсон',
  missing: 'AI-д ороогүй (хязгаар эсвэл нэр/тайлбарт хувийн мэдээлэл)',
  price_mismatch: 'Үнийг AI хэлж чадахгүй (дүн таарахгүй)',
  desc_truncated: 'Тайлбар урт — эхний хэсэг л орно',
  no_desc: 'Тайлбаргүй — AI зөвхөн нэр, үнийг мэднэ',
  no_duration: 'Хугацаа алга',
  no_price: 'Үнэ нийтэд харагддаггүй — AI «үнийг ажилтан хэлнэ» гэнэ',
};
const CHECK_LEVEL = { hidden_leak: 'err', missing: 'err', price_mismatch: 'err', desc_truncated: 'warn', no_desc: 'warn', no_duration: 'warn', no_price: 'info' };
const covRows = () => (cov ? [...(cov.services || []), ...(cov.packages || [])] : []);
function covName(kind, id) { const r = covRows().find((x) => x.kind === kind && x.id === id); return r ? r.name : ''; }
/** Холбосон мэдлэгийн үйлчилгээний нэр (coverage → сайтын анхдагч каталог) */
function svcName(id) { return covName('service', id) || covName('package', id) || (DEFAULTS.treatments || []).find((t) => t.id === id)?.n || ''; }
/** Үйлчилгээнд холбосон мэдлэг (admin-ийн бүх бичлэг: ноорог ч) */
const linkedKb = (id) => [...kb.values()].filter((r) => kbServiceId(r.id) === id);
const isIssue = (r) => r.checks.some((c) => CHECK_LEVEL[c] === 'err' || CHECK_LEVEL[c] === 'warn');

function svcRowHtml(r) {
  const label = r.kind === 'package' ? `Багц «${r.name}»` : r.name;
  const tone = r.hidden ? 'muted' : r.checks.some((c) => CHECK_LEVEL[c] === 'err') ? 'err' : isIssue(r) ? 'warn' : 'ok';
  const toneText = r.hidden ? 'Нуусан — AI-д орохгүй' : tone === 'err' ? 'Алдаа' : tone === 'warn' ? 'Анхаарах' : 'AI мэднэ';
  const facts = [];
  if (!r.hidden) {
    facts.push(r.price ? `Үнэ ${r.price}` : 'Үнэ: ажилтан хэлнэ');
    if (r.kind === 'service') {
      if (r.duration) facts.push(`Хугацаа ${r.duration}`);
      facts.push(!r.descChars ? 'Тайлбаргүй' : r.descSent < r.descChars ? `Тайлбар ${fmtN(r.descSent)}/${fmtN(r.descChars)} тэмдэгт` : `Тайлбар бүтэн (${fmtN(r.descChars)} тэмдэгт)`);
    }
  }
  const qa = kbReady ? linkedKb(r.id) : [];
  const pub = qa.filter((x) => x.status === 'published').length;
  const qaText = !kbReady ? '' : qa.length ? `Асуулт-хариулт: ${qa.length}${qa.length > pub ? ` (${kbStatusLabel('draft')} ${qa.length - pub})` : ''}` : '';
  if (qaText) facts.push(qaText);
  // no_price-ийг дээрх «Үнэ: ажилтан хэлнэ» аль хэдийн хэлдэг
  const notes = r.checks.filter((c) => CHECK_TEXT[c] && c !== 'no_price').map((c) => `<li class="ms-chk ms-chk--${CHECK_LEVEL[c]}">${esc(CHECK_TEXT[c])}</li>`).join('');
  // Гарчгийн эхний «<нэр> — »-г хасаж богиносгоно; «AI ашиглахгүй» бол тэмдэглэнэ
  const short = (t) => {
    const x = String(t || '');
    const pre = [`${r.name} — `, `Багц «${r.name}» — `].find((p) => x.startsWith(p));
    return excerpt(pre ? x.slice(pre.length) : x, 40);
  };
  const qaLinks = qa.map((x) => `<button class="btn btn--ghost btn--sm" type="button" data-kb-edit="${esc(x.id)}" aria-label="Засах: ${esc(x.title)}">${esc(short(x.title))}${x.status === 'published' ? '' : ` (${esc(kbStatusLabel('draft'))})`}</button>`).join('');
  const key = `${r.kind}:${r.id}`;
  return `<li class="ms-item ms-svc" data-key="${esc(key)}">
    <div class="ms-item__body">
      <p class="ms-item__title"><span class="ms-tone ms-tone--${tone}">${esc(toneText)}</span> <strong>${esc(label)}</strong></p>
      ${facts.length ? `<p class="ms-item__meta muted">${facts.map(esc).join(' · ')}</p>` : ''}
      ${notes ? `<ul class="ms-chks">${notes}</ul>` : ''}
      ${qaLinks && r.hidden ? '<p class="ms-item__meta muted">Нуусан тул доорх мэдлэг AI-д орохгүй.</p>' : ''}
      ${qaLinks ? `<div class="ms-svc__qa">${qaLinks}</div>` : ''}
    </div>
    <div class="ms-item__act">
      ${r.hidden ? '' : `<button class="btn btn--outline btn--sm" type="button" data-svc-try="${esc(key)}" aria-label="Турших: ${esc(label)}">Турших</button>`}
      ${!r.hidden ? `<button class="btn btn--outline btn--sm" type="button" data-svc-qa="${esc(r.id)}" aria-label="Асуулт-хариулт нэмэх: ${esc(label)}"${kbReady ? '' : ' disabled'}>+ Асуулт-хариулт</button>` : ''}
    </div>
  </li>`;
}
function renderSvc() {
  if (!cov) { svcOut.innerHTML = ''; setText(svcMeta, ''); return; }
  const s = cov.summary || {};
  setText(svcSum, `${N0(s.services)} үйлчилгээ (сайтад ${N0(s.servicesVisible)}) · ${N0(s.packages)} багц · AI-д орсон ${N0(s.inPrompt)} · алдаа ${N0(s.errors)} · анхаарах ${N0(s.warnings)}${(cov.orphans || []).length ? ` · каталогт байхгүй үйлчилгээнд холбосон мэдлэг ${cov.orphans.length}` : ''}`);
  svcSum.classList.toggle('is-warn', N0(s.errors) > 0);
  // Ангиллын сонголт (дараалал = каталогийнх)
  const cats = [];
  for (const r of cov.services || []) if (r.catKey && !cats.some((c) => c.key === r.catKey)) cats.push({ key: r.catKey, name: r.category || r.catKey });
  if ((cov.packages || []).length) cats.push({ key: '_pkg', name: 'Багц' });
  const want = `<option value="">Бүгд</option>${cats.map((c) => `<option value="${esc(c.key)}">${esc(c.name)}</option>`).join('')}`;
  if (svcCat.dataset.sig !== want) { const cur = svcCat.value; svcCat.innerHTML = want; svcCat.dataset.sig = want; svcCat.value = cats.some((c) => c.key === cur) ? cur : ''; }
  const q = svcSearch.value.trim().toLowerCase();
  const cat = svcCat.value;
  const onlyIssues = svcIssues.checked;
  const groups = [...cats.map((c) => ({ ...c, rows: c.key === '_pkg' ? cov.packages : cov.services.filter((r) => r.catKey === c.key) })),
    { key: '_other', name: 'Ангилалгүй', rows: (cov.services || []).filter((r) => !r.catKey) }];
  let shown = 0;
  const html = groups.filter((gr) => !cat || gr.key === cat).map((gr) => {
    const rows = gr.rows.filter((r) => (!q || r.name.toLowerCase().includes(q)) && (!onlyIssues || isIssue(r)));
    shown += rows.length;
    return rows.length ? `<h3 class="ms-sub">${esc(gr.name)} <span class="muted">(${rows.length})</span></h3><ul class="ms-items">${rows.map(svcRowHtml).join('')}</ul>` : '';
  }).join('');
  // Дахин зурахад фокусыг ижил товч руу буцаана
  const a = document.activeElement;
  const keep = a && svcOut.contains(a) ? (a.dataset.svcTry ? `[data-svc-try="${CSS.escape(a.dataset.svcTry)}"]` : a.dataset.svcQa ? `[data-svc-qa="${CSS.escape(a.dataset.svcQa)}"]` : a.dataset.kbEdit ? `[data-kb-edit="${CSS.escape(a.dataset.kbEdit)}"]` : '') : '';
  svcOut.innerHTML = html || `<p class="empty muted">${q || onlyIssues || cat ? 'Шүүлтэд тохирох мөр алга.' : 'Каталог хоосон.'}</p>`;
  if (keep) $(keep, svcOut)?.focus();
  setText(svcMeta, `${shown} мөр`);
}
const N0 = (x) => Number(x) || 0;
/** `knowledge` (ноороггүй) хариуг «Үйлчилгээ бүрээр»-т хадгална */
function takeCoverage(k) { if (k && k.coverage) { cov = k.coverage; renderSvc(); } }
async function loadCoverage() {
  if (covLoading || !session.user) return;
  const g = gen;
  covLoading = true;
  svcReload.setAttribute('aria-disabled', 'true');
  svcOut.setAttribute('aria-busy', 'true');
  setText(svcSum, 'Каталогийг шалгаж байна…');
  try {
    const j = await api('knowledge', {});
    if (!alive(g)) return;
    takeCoverage(j.knowledge);
    if (!cov) setText(svcSum, 'Сервер каталогийн тайлан буцаасангүй.');
  } catch (e) {
    if (!alive(g)) return;
    setText(svcSum, `${apiMsg(e)} Каталогийг шалгаж чадсангүй.`);
  } finally {
    if (alive(g)) { covLoading = false; svcReload.removeAttribute('aria-disabled'); svcOut.setAttribute('aria-busy', 'false'); }
  }
}
svcReload.addEventListener('click', loadCoverage);
let svcT = 0;
svcSearch.addEventListener('input', () => { clearTimeout(svcT); svcT = setTimeout(renderSvc, 120); });
svcCat.addEventListener('change', renderSvc);
svcIssues.addEventListener('change', renderSvc);
svcOut.addEventListener('click', (e) => {
  const t = e.target.closest('[data-svc-try]');
  if (t) {
    const [kind, id] = [t.dataset.svcTry.slice(0, t.dataset.svcTry.indexOf(':')), t.dataset.svcTry.slice(t.dataset.svcTry.indexOf(':') + 1)];
    const r = covRows().find((x) => x.kind === kind && x.id === id);
    if (!r) return;
    tryText.value = kind === 'package' ? `«${r.name}» багцад юу багтдаг вэ? Үнэ нь хэд вэ?` : `«${r.name}» гэж юу вэ? Үнэ, хугацаа нь хэд вэ?`;
    tryText.removeAttribute('aria-invalid');
    setStatus(tryStatus, 'Асуултыг бэлдлээ — засаад «AI-аас ноорог авах»-ыг дарна уу.', '');
    refreshCounters(tryForm);
    showSubOf(tryForm);   // «Шалгалт» дэд таб
    tryForm.scrollIntoView({ block: 'start' });
    tryText.focus({ preventScroll: true });
    return;
  }
  const q = e.target.closest('[data-svc-qa]');
  if (q) {
    const id = q.dataset.svcQa;
    const name = svcName(id);
    const pkg = covRows().some((x) => x.kind === 'package' && x.id === id);
    openKb(null, { opener: q, prefill: { id: newServiceKbId(id), title: Array.from(`${pkg ? `Багц «${name}»` : name || 'Үйлчилгээ'} — ${pkg ? 'юу багтдаг, асуулт' : 'түгээмэл асуулт'}`).slice(0, KB_LIMITS.title).join(''), body: 'А: \nХ: ' } });
    return;
  }
  const k = e.target.closest('[data-kb-edit]');
  if (k) openKb(k.dataset.kbEdit, { opener: k });
});

/* ---------- Мэдлэг (messenger_kb) ---------- */
$('#msKbStatus').innerHTML = KB_STATUS.map((s) => `<label class="ms-mode"><input type="radio" name="ms-kb-status" value="${s.key}"> <span><strong>${esc(s.label)}</strong><small>${esc(s.hint)}</small></span></label>`).join('');
const excerpt = (s, n) => { const a = Array.from(String(s || '').replace(/\s+/g, ' ').trim()); return a.length > n ? `${a.slice(0, n).join('')}…` : a.join(''); };
const meta = (r) => `${esc(fmtDate(r.updatedAt))}${r.updatedBy ? ` · ${esc(r.updatedBy)}` : ''}`;
const fmtN = (n) => Number(n).toLocaleString('en-US');

/** Жагсаалтын шүүлт (all | published | draft) — хуудас нээлттэй байх хугацаанд; хайлт = #msKbSearch */
let kbFilter = 'all';
kbChips.innerHTML = KB_FILTERS.map((f) => `<button class="chip" type="button" data-f="${f.key}" aria-pressed="false">${esc(f.label)} <span data-n></span></button>`).join('');
function syncKbChips(counts) {
  $$('.chip', kbChips).forEach((c) => {
    const on = c.dataset.f === kbFilter;
    c.classList.toggle('is-active', on);
    c.setAttribute('aria-pressed', String(on));
    $('[data-n]', c).textContent = counts ? `(${counts[c.dataset.f]})` : '';
  });
  if (kbHint) setText(kbHint, kbFilterHint(kbFilter));
}
syncKbChips(null);   // ачаалахаас өмнө ч «Бүгд» сонгогдсон харагдана
function renderKb() {
  const all = sortKb([...kb.values()]);
  // Хайлтад холбосон үйлчилгээний нэр ч орно (мөрийн тэмдэг дээр харагддаг)
  const rows = all.filter((r) => kbMatches(r, kbFilter, kbSearch.value, svcName(kbServiceId(r.id))));
  syncKbChips(kbReady ? kbCounts(all) : null);
  if (kbReady) {
    const b = kbBudget(all);
    // «AI ашигладаг»-ийн тоо шүүлтийн товчин дээр; AI уншдаг хэмжээ = «AI ашигладаг» мэдлэгийнх (шүүлтээс үл хамаарна)
    setText(kbMeta, kbMetaText({ total: all.length, shown: rows.length, budget: b, capped: all.length >= READ_LIMIT ? READ_LIMIT : 0 }));
    kbMeta.classList.toggle('is-warn', b.over);
  }
  kbList.innerHTML = !kbReady ? '' : !rows.length && all.length ? '<li class="empty"><p><strong>Шүүлтэд тохирох мэдлэг алга.</strong></p><p class="muted">Дээрх шүүлт, хайлтаа өөрчилнө үү.</p></li>' : rows.length ? rows.map((r) => {
    const voice = r.id === KB_VOICE_ID;
    const title = voice ? KB_VOICE_TITLE : r.title;
    const sid = kbServiceId(r.id);
    return `<li class="ms-item${kbEdit && kbEdit.id === r.id ? ' is-editing' : ''}" data-id="${esc(r.id)}">
      <div class="ms-item__body">
        <p class="ms-item__title"><span class="ms-tone ms-tone--${r.status === 'published' ? 'ok' : 'muted'}">${esc(kbStatusLabel(r.status) || r.status)}</span>${sid ? ` <span class="ms-tone ms-tone--${svcName(sid) ? 'info' : 'warn'}">${esc(svcName(sid) || 'Каталогт байхгүй үйлчилгээ')}</span>` : ''} <strong>${esc(title)}</strong></p>
        <p class="ms-item__text">${esc(excerpt(r.body, 240))}</p>
        <p class="ms-item__meta muted">${meta(r)}</p>
      </div>
      <div class="ms-item__act">
        <button class="btn btn--outline btn--sm" type="button" data-kb-edit="${esc(r.id)}" aria-label="Засах: ${esc(title)}">Засах</button>
        <button class="btn btn--danger-ghost btn--sm" type="button" data-kb-del="${esc(r.id)}" aria-label="Устгах: ${esc(title)}">Устгах</button>
      </div>
    </li>`;
  }).join('') : '<li class="empty"><p><strong>Мэдлэг алга.</strong></p><p class="muted">«Шинэ мэдлэг»-ээр түгээмэл асуулт, бодлогоо нэмнэ үү. Одоо AI зөвхөн сайтын каталогийг мэднэ.</p></li>';
  if (cov) renderSvc();
}

const readKb = () => ({
  title: kbEdit && kbEdit.id === KB_VOICE_ID ? KB_VOICE_TITLE : kbTitle.value.trim(),
  body: kbBody.value.trim(),
  status: ($('input[name="ms-kb-status"]:checked', kbForm) || {}).value || '',
});
const kbDirty = () => !!kbEdit && JSON.stringify(readKb()) !== kbEdit.snap;
async function openKb(id, { voice = false, opener = null, prefill = null } = {}) {
  if (busy) { busyMsg(); return; }
  // «Үйлчилгээ» дэд табаас нээсэн эсэх — ЭНД тогтооно: доорх renderKb() каталогийг дахин зурж, товчийг DOM-оос салгана
  const fromSvc = !!opener && svcOut.contains(opener);
  const realId = id || (voice ? KB_VOICE_ID : null);
  // Засаж буй бичлэгийнхээ «Засах»-ыг дахин дарвал хадгалаагүй засварыг ХАЯХГҮЙ — маягт руу аваачна
  if (kbEdit && realId && kbEdit.id === realId) { showSubOf(kbForm); kbForm.scrollIntoView({ block: 'start' }); (realId === KB_VOICE_ID ? kbBody : kbTitle).focus({ preventScroll: true }); return; }
  if (kbEdit && !(await closeKb({ refocus: false }))) return;
  if (!kbReady) return;
  const cur = realId ? kb.get(realId) : null;
  const finalId = realId || (prefill && prefill.id) || newKbId();
  const isVoice = finalId === KB_VOICE_ID;
  kbEdit = { id: finalId, isNew: !cur, snap: '', opener: opener || (isVoice ? btnVoice : btnKbNew), fromSvc };
  $('#msKbFormH').textContent = isVoice ? KB_VOICE_TITLE : cur ? 'Мэдлэг засах' : 'Шинэ мэдлэг';
  $('#msKbTitleField').hidden = isVoice;
  kbTitle.value = isVoice ? KB_VOICE_TITLE : cur ? cur.title || '' : prefill ? prefill.title || '' : '';
  kbBody.value = cur ? cur.body || '' : prefill ? prefill.body || '' : '';
  $('#ms-kb-body-l').textContent = isVoice ? 'Өнгө аяс, хэллэг, нэмэлт заавар' : 'Агуулга';
  $('#ms-kb-body-hint').textContent = isVoice
    ? 'Жишээ: «Найрсаг, товч, мэргэжлийн. "Та" хэлбэрээр. Захиалгыг сайтаар хийхийг санал болго.» Хатуу дүрмийг (эмнэлгийн зөвлөгөө өгөхгүй, үнэ зохиохгүй) өөрчилж чадахгүй.'
    : kbServiceId(finalId)
      ? covRows().some((x) => x.kind === 'package' && x.id === kbServiceId(finalId))
        ? `«${svcName(kbServiceId(finalId))}» багцад юу багтдаг (үйлчилгээ × тоо), хэнд тохирох, түгээмэл асуулт. Мөр бүрт «А: асуулт / Х: хариулт». Үнийг каталог аль хэдийн өгдөг. Утас, имэйл бүү бич.`
        : `«${svcName(kbServiceId(finalId))}»-ийн түгээмэл асуулт, хариулт. Мөр бүрт «А: асуулт / Х: хариулт». Үнэ, хугацааг каталог аль хэдийн өгдөг — давтахгүй. Утас, имэйл бүү бич.`
      : 'AI энэ текстийг баримт болгон иш татна. Товч, тодорхой бичнэ үү. Утас, имэйл бүү бич.';
  const st = cur ? cur.status : 'draft';
  $$('input[name="ms-kb-status"]', kbForm).forEach((r) => { r.checked = r.value === st; });
  kbEdit.snap = JSON.stringify(readKb());
  clearErrors(kbForm);
  setStatus(kbStatusEl, '', '');
  kbForm.hidden = false;
  attachCounters(kbForm);
  refreshCounters(kbForm);
  renderKb();
  showSubOf(kbForm);   // «Үйлчилгээ» дэд табын «+ Асуулт-хариулт», «Засах»-аас нээхэд маягт «Мэдлэг» дэд табд байна
  kbForm.scrollIntoView({ block: 'start' });
  (isVoice ? kbBody : kbTitle).focus({ preventScroll: true });
  onDirty();
}
/** @returns {Promise<boolean>} хаасан эсэх */
async function closeKb({ force = false, refocus = true } = {}) {
  if (!kbEdit) return true;
  if (!force && kbDirty() && !(await dialog({ title: 'Хадгалаагүй өөрчлөлт байна', body: 'Мэдлэгийн засварыг хадгалахгүй хаах уу?', confirm: 'Хадгалалгүй хаах', cancel: 'Үлдэх', danger: true }))) return false;
  const { id, opener, fromSvc } = kbEdit;
  // Жагсаалт дахь байр: хадгалсны дараа мөр шүүлтээс гарвал («AI ашиглахгүй» → «AI ашигладаг») дараагийн мөр рүү аваачна
  const at = $$('[data-kb-edit]', kbList).findIndex((b) => b.dataset.kbEdit === id);
  kbEdit = null;
  kbForm.hidden = true;
  clearErrors(kbForm);
  renderKb();
  if (refocus) {
    // «Үйлчилгээ»-ээс нээсэн бол тэр мөрийн товч руу (жагсаалт дахин зурагдсан байж болно): «+ Асуулт-хариулт» эсвэл мөрийн «Засах»
    const svcBtn = !fromSvc ? null
      : opener.dataset.svcQa ? $(`[data-svc-qa="${CSS.escape(opener.dataset.svcQa)}"]`, svcOut)
        : $(`[data-kb-edit="${CSS.escape(id)}"]`, svcOut) || $(`[data-svc-qa="${CSS.escape(kbServiceId(id))}"]`, svcOut);
    const list = $$('[data-kb-edit]', kbList);
    const btn = svcBtn || list.find((b) => b.dataset.kbEdit === id) || (at >= 0 && list.length ? list[Math.min(at, list.length - 1)] : null);
    focusBack(btn || (opener && opener.isConnected && !opener.disabled ? opener : btnKbNew), btnKbNew);
  }
  onDirty();
  return true;
}
function setBusy(op, form) {
  busy = op;
  if (form) form.inert = !!op;
  syncOpeners();
}
async function saveKb() {
  if (!kbEdit || !session.user) return;
  if (busy) { busyMsg(); return; }
  const v = readKb();
  const errs = validateKb(v);
  if (errs.length) {
    const el = { title: kbTitle, body: kbBody, status: $('input[name="ms-kb-status"]', kbForm) };
    showErrors(kbErr, errs.map((e) => ({ msg: e.msg, el: el[e.field] })), kbForm, { level: 4 });
    return;
  }
  clearErrors(kbForm);
  const ed = kbEdit;
  const g = gen;
  setBusy('kb', kbForm);
  setStatus(kbStatusEl, 'Хадгалж байна…', '');
  try {
    const ref = doc(db, 'messenger_kb', ed.id);
    // Шинэ бичлэг (ялангуяа «Брэнд дуу хоолой») — өөр таб/цонхонд аль хэдийн үүссэн бол дарж бичихгүй
    if (ed.isNew && (await getDoc(ref)).exists()) {
      if (!alive(g)) return;
      setStatus(kbStatusEl, 'Энэ бичлэг аль хэдийн үүссэн байна (өөр цонхноос). «Дахин ачаалах» дараад засна уу.', 'err');
      return;
    }
    const data = { title: v.title.slice(0, KB_LIMITS.title), body: v.body, status: v.status, updatedAt: serverTimestamp(), updatedBy: session.user.email };
    await commitWithRev([['set', ref, data]]);
    if (!alive(g)) return;
    kb.set(ed.id, { id: ed.id, ...data, updatedAt: new Date() });
    if (kbEdit === ed) { setBusy('', kbForm); await closeKb({ force: true }); }
    else renderKb();
    snack(v.status === 'published' ? 'Хадгаллаа — AI 1 минутын дотор ашиглана' : 'Хадгаллаа — AI ашиглахгүй');
  } catch (e) {
    if (!alive(g)) return;
    setStatus(kbStatusEl, errText(e), 'err');
  } finally {
    if (alive(g)) {
      setBusy('', kbForm);
      // inert болсон маягтаас фокус алдагдсан бол «Хадгалах» руу
      if (kbEdit === ed && (document.activeElement === document.body || !document.activeElement)) $('#btnMsKbSave').focus();
      onDirty();
    }
  }
}
async function delKb(id, btn) {
  const r = kb.get(id);
  if (!r) return;
  if (busy) { busyMsg(); return; }
  const title = id === KB_VOICE_ID ? KB_VOICE_TITLE : r.title;
  if (!(await dialog({ title: 'Мэдлэг устгах уу?', body: [`«${title}» бүр мөсөн устгагдана. AI 1 минутын дотор ашиглахаа болино.`, 'Түр нуух бол «Засах» → «Ноорог» болгож хадгална уу.'], confirm: 'Устгах', cancel: 'Болих', danger: true }))) return;
  const g = gen;
  setBusy('del');
  try {
    await commitWithRev([['delete', doc(db, 'messenger_kb', id)]]);
    if (!alive(g)) return;
    kb.delete(id);
    if (kbEdit && kbEdit.id === id) { kbEdit = null; kbForm.hidden = true; }
    renderKb();
    snack(`«${title}» устгагдлаа`);
    setBusy('');   // товчийг идэвхжүүлээд фокус (идэвхгүй товч фокус авдаггүй)
    btnKbNew.focus();
  } catch (e) {
    if (!alive(g)) return;
    snack(errText(e), { error: true });
    if (btn && btn.isConnected) btn.focus();
  } finally { if (alive(g)) { setBusy(''); onDirty(); } }
}
btnKbNew.addEventListener('click', () => openKb(null, { opener: btnKbNew }));
btnVoice.addEventListener('click', () => openKb(null, { voice: true, opener: btnVoice }));
$('#btnMsKbCancel').addEventListener('click', () => closeKb());
kbForm.addEventListener('submit', (e) => { e.preventDefault(); saveKb(); });
kbForm.addEventListener('input', (e) => { clearFieldError(e.target); onDirty(); });
kbForm.addEventListener('change', () => onDirty());
kbChips.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  kbFilter = b.dataset.f;
  renderKb();
});
let kbT = 0;
kbSearch.addEventListener('input', () => { clearTimeout(kbT); kbT = setTimeout(renderKb, 120); });
kbList.addEventListener('click', (e) => {
  const ed = e.target.closest('[data-kb-edit]');
  if (ed) { openKb(ed.dataset.kbEdit, { opener: ed }); return; }
  const del = e.target.closest('[data-kb-del]');
  if (del) delKb(del.dataset.kbDel, del);
});

/* ---------- Жишээ (messenger_examples) ---------- */
$('#msExKinds').innerHTML = EX_KINDS.map((k) => `<label class="ms-mode"><input type="radio" name="ms-ex-kind" value="${k.key}"> <span><strong>${esc(k.label)}</strong><small>${esc(k.hint)}</small></span></label>`).join('');

function renderEx() {
  const rows = [...ex.values()].sort((a, b) => MS(b.updatedAt) - MS(a.updatedAt));
  if (exReady) {
    const good = rows.filter((r) => r.kind === 'good').length;
    const b = exampleBudget(rows);
    setText(exMeta, rows.length
      ? `${rows.length} жишээ · сайн ${good}, муу ${rows.length - good} · AI-д сүүлийн ${b.used} нь орно${b.used < rows.length ? ` (хуучин ${rows.length - b.used} нь хязгаараас хэтэрсэн тул орохгүй)` : ''}${rows.length >= READ_LIMIT ? ` · эхний ${READ_LIMIT}` : ''}`
      : '');
    exMeta.classList.toggle('is-warn', b.used < rows.length);
  }
  exList.innerHTML = !exReady ? '' : rows.length ? rows.map((r) => `<li class="ms-item${exEdit && exEdit.id === r.id ? ' is-editing' : ''}" data-id="${esc(r.id)}">
      <div class="ms-item__body">
        <p class="ms-item__title"><span class="ms-tone ms-tone--${r.kind === 'good' ? 'ok' : 'warn'}">${esc(exKindLabel(r.kind) || r.kind)}</span> <strong>${esc(excerpt(r.userText, 120))}</strong></p>
        ${r.reply ? `<p class="ms-item__text"><span class="ms-who">Хариу:</span> ${esc(excerpt(r.reply, 220))}</p>` : ''}
        ${r.note ? `<p class="ms-item__text"><span class="ms-who">Тайлбар:</span> ${esc(excerpt(r.note, 160))}</p>` : ''}
        <p class="ms-item__meta muted">${meta(r)}${/^x_/.test(r.id) ? ' · ноорогоос (180 хоногийн дараа автоматаар устна)' : ''}</p>
      </div>
      <div class="ms-item__act">
        <button class="btn btn--outline btn--sm" type="button" data-ex-edit="${esc(r.id)}" aria-label="Засах: ${esc(excerpt(r.userText, 60))}">Засах</button>
        <button class="btn btn--danger-ghost btn--sm" type="button" data-ex-del="${esc(r.id)}" aria-label="Устгах: ${esc(excerpt(r.userText, 60))}">Устгах</button>
      </div>
    </li>`).join('') : '<li class="empty"><p><strong>Жишээ алга.</strong></p><p class="muted">«Асуултууд» хэсэгт үнэлсэн картаас «Жишээ болгох» дарж эсвэл «Шинэ жишээ»-ээр нэмнэ үү.</p></li>';
}

const readEx = () => ({
  kind: ($('input[name="ms-ex-kind"]:checked', exForm) || {}).value || '',
  userText: exUser.value.trim(),
  reply: exReply.value.trim(),
  note: exNote.value.trim(),
});
const exDirty = () => !!exEdit && JSON.stringify(readEx()) !== exEdit.snap;
const setExKindText = () => {
  const bad = (($('input[name="ms-ex-kind"]:checked', exForm) || {}).value) === 'bad';
  $('#ms-ex-reply-l').textContent = bad ? 'Буруу хариу (AI ингэж хэлж болохгүй)' : 'Зөв хариу';
};
/**
 * @param {string|null} id
 * @param {{ prefill?: object, focusEl?: HTMLElement, opener?: HTMLElement, newId?: string, notice?: string }} [o]
 *   newId — ноорогоос үүсэх жишээний тогтмол id; prefill-тэй шинэ жишээ = «хадгалаагүй» (хадгалахыг санууна)
 */
async function openEx(id, o = {}) {
  if (busy) { busyMsg(); return; }
  const targetId = id || o.newId || null;
  if (exEdit && targetId && exEdit.id === targetId && !o.prefill) { deps.selectTab('train'); showSubOf(exForm); exForm.scrollIntoView({ block: 'start' }); (o.focusEl || exUser).focus({ preventScroll: true }); return; }
  if (exEdit && !(await closeEx({ refocus: false }))) return;
  deps.selectTab('train');
  showSubOf(exForm);   // «Ноорог» таб, «Шалгалт» дэд табын туршилтын хариунаас нээхэд маягт «Жишээ» дэд табд байна
  const cur = id ? ex.get(id) : null;
  exEdit = { id: targetId || newExampleId(), isNew: !cur, snap: '', opener: o.opener || btnExNew, fromDraft: /^x_/.test(targetId || '') };
  const v = o.prefill || cur || { kind: 'good', userText: '', reply: '', note: '' };
  $('#msExFormH').textContent = cur ? 'Жишээ засах' : 'Шинэ жишээ';
  $$('input[name="ms-ex-kind"]', exForm).forEach((r) => { r.checked = r.value === v.kind; });
  exUser.value = v.userText || '';
  exReply.value = v.reply || '';
  exNote.value = v.note || '';
  setExKindText();
  // Ноорогоос: үйлчлүүлэгчийн бодит текст — хадгалахаас өмнө хувийн мэдээллийг арилгуулна
  exPrivacy.hidden = !exEdit.fromDraft;
  setText($('#msExPrivacyMsg'), o.notice || '');
  exEdit.snap = o.prefill ? '' : JSON.stringify(readEx());
  clearErrors(exForm);
  setStatus(exStatusEl, '', '');
  exForm.hidden = false;
  attachCounters(exForm);
  refreshCounters(exForm);
  renderEx();
  exForm.scrollIntoView({ block: 'start' });
  (o.focusEl || exUser).focus({ preventScroll: true });
  onDirty();
}
async function closeEx({ force = false, refocus = true } = {}) {
  if (!exEdit) return true;
  if (!force && exDirty() && !(await dialog({ title: 'Хадгалаагүй өөрчлөлт байна', body: 'Жишээний засварыг хадгалахгүй хаах уу?', confirm: 'Хадгалалгүй хаах', cancel: 'Үлдэх', danger: true }))) return false;
  const { id, opener } = exEdit;
  exEdit = null;
  exForm.hidden = true;
  exPrivacy.hidden = true;
  clearErrors(exForm);
  renderEx();
  if (refocus) {
    // Хадгалсан бол жагсаалтын мөр рүү; болиулсан бол нээсэн товч руу (туршилтын хариу = «Шалгалт» дэд таб; «Ноорог» табын
    // карт харагдахгүй тул «Шинэ жишээ» рүү)
    const btn = id && $(`[data-ex-edit="${CSS.escape(id)}"]`, exList);
    focusBack(btn || (opener && opener.isConnected && !opener.disabled ? opener : btnExNew), btnExNew);
  }
  onDirty();
  return true;
}
async function saveEx() {
  if (!exEdit || !session.user) return;
  if (busy) { busyMsg(); return; }
  const v = readEx();
  const errs = validateExample(v);
  if (errs.length) {
    const el = { kind: $('input[name="ms-ex-kind"]', exForm), userText: exUser, reply: exReply, note: exNote };
    showErrors(exErr, errs.map((e) => ({ msg: e.msg, el: el[e.field] })), exForm, { level: 4 });
    return;
  }
  clearErrors(exForm);
  const ed = exEdit;
  const g = gen;
  setBusy('ex', exForm);
  setStatus(exStatusEl, 'Хадгалж байна…', '');
  try {
    const ref = doc(db, 'messenger_examples', ed.id);
    if (ed.isNew && !ed.fromDraft && (await getDoc(ref)).exists()) {
      if (!alive(g)) return;
      setStatus(exStatusEl, 'Энэ жишээ аль хэдийн үүссэн байна. «Дахин ачаалах» дараад засна уу.', 'err');
      return;
    }
    const data = { userText: v.userText, reply: v.reply, kind: v.kind, note: v.note, updatedAt: serverTimestamp(), updatedBy: session.user.email };
    await commitWithRev([['set', ref, data]]);
    if (!alive(g)) return;
    ex.set(ed.id, { id: ed.id, ...data, updatedAt: new Date() });
    if (exEdit === ed) { setBusy('', exForm); await closeEx({ force: true }); }
    else renderEx();
    deps.onExamplesChange();
    const b = exampleBudget([...ex.values()]);
    snack(`${exKindLabel(v.kind)} хадгалагдлаа — AI 1 минутын дотор ашиглана${b.used < ex.size ? '. Анхаар: жишээний хязгаар хэтэрсэн — хамгийн хуучин нь AI-д орохгүй.' : ''}`);
  } catch (e) {
    if (!alive(g)) return;
    setStatus(exStatusEl, errText(e), 'err');
  } finally {
    if (alive(g)) {
      setBusy('', exForm);
      if (exEdit === ed && (document.activeElement === document.body || !document.activeElement)) $('#btnMsExSave').focus();
      onDirty();
    }
  }
}
async function delEx(id, btn) {
  const r = ex.get(id);
  if (!r) return;
  if (busy) { busyMsg(); return; }
  if (!(await dialog({ title: 'Жишээ устгах уу?', body: `«${excerpt(r.userText, 80)}» жишээ бүр мөсөн устгагдана.`, confirm: 'Устгах', cancel: 'Болих', danger: true }))) return;
  const g = gen;
  setBusy('del');
  try {
    await commitWithRev([['delete', doc(db, 'messenger_examples', id)]]);
    if (!alive(g)) return;
    ex.delete(id);
    if (exEdit && exEdit.id === id) { exEdit = null; exForm.hidden = true; }
    renderEx();
    deps.onExamplesChange();
    snack('Жишээ устгагдлаа');
    setBusy('');
    btnExNew.focus();
  } catch (e) {
    if (!alive(g)) return;
    snack(errText(e), { error: true });
    if (btn && btn.isConnected) btn.focus();
  } finally { if (alive(g)) { setBusy(''); onDirty(); } }
}
btnExNew.addEventListener('click', () => openEx(null, { opener: btnExNew }));
$('#btnMsExCancel').addEventListener('click', () => closeEx());
exForm.addEventListener('submit', (e) => { e.preventDefault(); saveEx(); });
exForm.addEventListener('input', (e) => { clearFieldError(e.target); onDirty(); });
exForm.addEventListener('change', (e) => { if (e.target.name === 'ms-ex-kind') setExKindText(); onDirty(); });
exList.addEventListener('click', (e) => {
  const ed = e.target.closest('[data-ex-edit]');
  if (ed) { openEx(ed.dataset.exEdit, { opener: ed }); return; }
  const del = e.target.closest('[data-ex-del]');
  if (del) delEx(del.dataset.exDel, del);
});

/**
 * «Ноорог» карт → жишээ. Шууд хадгалахгүй (аудит 2026-11-27: үйлчлүүлэгчийн бодит текст бүх ярианы prompt-д орно) —
 * урьдчилан бөглөсөн засварлагчийг нээж, нэр, нас, эрүүл мэндийн мэдээллийг арилгуулаад хадгалуулна. Аль хэдийн байвал
 * засна; үнэлгээ өөрчлөгдсөн бол шинэ үнэлгээгээр бөглөнө.
 */
export async function exampleFromDraftAction(d, opener) {
  if (!session.user) return;
  if (busy) { busyMsg(); return; }
  const v = exampleFromDraft(d);
  if (!v) { snack('Энэ ноорогоос жишээ үүсгэх боломжгүй (AI-ийн хариу эсвэл таны зөв хариу алга).', { error: true }); return; }
  const id = exampleIdForDraft(d.id);
  const g = gen;
  let cur = ex.get(id);
  if (!cur) {
    setBusy('draft');
    try {
      const snap = await getDoc(doc(db, 'messenger_examples', id));   // жагсаалт 100-аар хязгаарлагдсан
      if (!alive(g)) return;
      if (snap.exists()) { cur = { id, ...snap.data() }; ex.set(id, cur); renderEx(); deps.onExamplesChange(); }
    } catch (e) {
      if (alive(g)) snack(errText(e), { error: true });
      return;
    } finally { if (alive(g)) setBusy(''); }
  }
  const state = exampleState(d, cur);
  const notice = state === 'stale'
    ? 'Ноорогийн үнэлгээ өөрчлөгдсөн тул жишээний төрөл, хариуг шинэ үнэлгээгээр бөглөлөө (асуулт нь жишээнд хадгалсан хэлбэрээрээ). Хувийн мэдээлэл үлдээгүйг шалгаад хадгална уу.'
    : 'Үйлчлүүлэгчийн бодит мессеж — нэр, нас, эрүүл мэндийн хувийн мэдээллийг арилгаад хадгална уу. Жишээ AI-ийн БҮХ ярианд ашиглагдана.';
  if (state === 'same') { openEx(id, { opener }); return; }
  // Хуучирсан: асуултыг жишээнд аль хэдийн (нэргүй болгосон) хэлбэрээр нь үлдээж, зөвхөн төрөл/хариу/тайлбарыг шинэ үнэлгээгээр
  const prefill = state === 'stale' && cur ? { ...v, userText: cur.userText || v.userText } : v;
  openEx(cur ? id : null, { newId: id, prefill, notice, opener });
}
/** «Жишээнд орсон» карт → засах */
export function editExample(id, opener) { openEx(id, { opener }); }

/* ---------- AI-д юу орж байна ---------- */
function knowHtml(k, withDrafts) {
  const f = k.facts || {};
  const N = (x) => Number(x) || 0;
  const label = (id) => {
    const [kind, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
    if (kind === 'kb') return rest === KB_VOICE_ID ? KB_VOICE_TITLE : `Мэдлэг «${(kb.get(rest) || {}).title || rest}»`;
    if (kind === 'example') return `Жишээ «${excerpt((ex.get(rest) || {}).userText || rest, 60)}»`;
    if (kind === 'page') return `Эмчилгээний хуудас «${rest}»`;
    return id;
  };
  const excluded = (k.excluded || []).map((e) => `<li>${esc(label(String(e.id)))} — ${esc(EXCLUDE_TEXT[e.reason] || e.reason)}</li>`).join('');
  const truncated = (k.truncated || []).map((id) => `<li>${esc(label(String(id)))} — урт тул эхний хэсгийг л оруулсан</li>`).join('');
  const examples = k.examples || [];
  return `<dl class="ms-kv">
      <div><dt>Сайтын үйлчилгээ / багц</dt><dd>${N(f.service)} / ${N(f.package)}</dd></div>
      <div><dt>Эмчилгээний хуудас</dt><dd>${N(f.page)}</dd></div>
      <div><dt>${withDrafts ? 'Мэдлэг («AI ашиглахгүй» нь ч орсон)' : 'AI ашигладаг мэдлэг'}</dt><dd>${N(f.kb)}</dd></div>
      <div><dt>Жишээ (сайн / муу)</dt><dd>${examples.filter((x) => x.kind === 'good').length} / ${examples.filter((x) => x.kind === 'bad').length}</dd></div>
      <div><dt>Брэнд дуу хоолой</dt><dd>${k.voice ? 'тохируулсан' : 'алга'}</dd></div>
      <div><dt>Хэмжээ (тэмдэгт)</dt><dd>${fmtN(N(k.chars?.knowledge) + N(k.chars?.examples))}</dd></div>
    </dl>
    ${excluded || truncated ? `<h3 class="ms-sub">Анхаарах</h3><ul class="ms-notes">${excluded}${truncated}</ul>` : '<p class="muted">Бүх бичлэг AI-д орж байна.</p>'}
    <p class="muted ms-small">AI хэлж болох дүн (зөвхөн тухайн баримтыг иш татахад): ${(k.allowedAmounts || []).map((n) => `₮${fmtN(n)}`).map(esc).join(', ') || '—'}${(k.allowedPercents || []).length ? `; хувь: ${k.allowedPercents.map((n) => `${esc(String(n))}%`).join(', ')}` : ''}. Хувилбар ${esc(k.promptVersion || '')} · ${esc(k.knowledgeRev || '')}</p>
    <details class="ms-ctx"><summary>AI-д очих мэдлэгийн бүтэн текст</summary>${(k.blocks || []).map((b, i) => `<pre class="ms-pre" tabindex="0" role="region" aria-label="${i === 0 ? 'Мэдлэгийн блок' : 'Жишээний блок'}">${esc(b)}</pre>`).join('')}</details>`;
}
knowBtn.addEventListener('click', async () => {
  if (knowing || !session.user) return;
  const g = gen;
  const withDrafts = knowDrafts.checked;
  knowing = true;
  knowBtn.setAttribute('aria-disabled', 'true');
  setStatus(knowStatus, 'Шалгаж байна…', '');
  try {
    const j = await api('knowledge', { includeDrafts: withDrafts });
    if (!alive(g)) return;
    knowOut.innerHTML = knowHtml(j.knowledge, withDrafts);
    if (!withDrafts) takeCoverage(j.knowledge);
    setStatus(knowStatus, 'Шалгалаа.', 'ok');
  } catch (err) {
    if (!alive(g)) return;
    knowOut.innerHTML = '';
    setStatus(knowStatus, apiMsg(err), 'err');
  } finally {
    if (alive(g)) { knowing = false; knowBtn.removeAttribute('aria-disabled'); }
  }
});

/* ---------- Eval (бодит Claude-тэй) ---------- */
const evalBtn = $('#btnMsEval'), evalStopBtn = $('#btnMsEvalStop'), evalStatus = $('#msEvalStatus'), evalProg = $('#msEvalProg'), evalOut = $('#msEvalOut'), evalHist = $('#msEvalHist');
/** Явж буй ажиллагаа (гарах/дахин ачаалахад хагас тайлан хадгалуулах) */
let evalRun = null;            // { runId, total, done, cost }
let evalAbandoned = false;     // abandonEval тайланг аль хэдийн гаргуулсан — давтан eval_finish илгээхгүй
/** Түр алдаа — хэсгийг дахин илгээх нь үнэгүй (сервер давтсан хэсгийг дахин төлөхгүй) */
const RETRY_CODES = new Set(['network', 'client_timeout', 'server_error', 'timeout', 'busy', 'auth_unavailable']);
const RETRY_DELAYS = [3000, 10_000, 30_000];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Eval явж байхад Messenger AI-ийн бүх таб, дэд табаас харагдах мөр (#msEvalBar) + «Шалгалт» дэд табын тэмдэг */
function syncEvalBar() {
  evalBar.hidden = !evaling;
  if (evaling) {
    const where = evalStop ? 'Eval зогсож байна — одоогийн хэсгийг дуусгаж байна.'
      : evalRun ? `Eval явж байна: ${evalRun.done} / ${evalRun.total} кейс · ${usd(evalRun.cost)}.` : 'Eval эхэлж байна…';
    setText(evalBarText, `${where} Дуустал хуудсыг бүү хаа — өөр таб руу шилжиж болно.`);
  }
  syncMarks();
}
$('#btnMsEvalBarShow').addEventListener('click', () => {
  deps.selectTab('train');
  selectSub('check');
  const h = $('#msEvalH');
  h.scrollIntoView({ block: 'start' });
  h.focus({ preventScroll: true });   // товч руу биш (Enter давхар дарахад «Зогсоох» санамсаргүй дарагдахгүй)
});
function evalReportHtml(r, heading, reason = '') {
  const s = r.summary || {};
  const risky = s.risky || { total: 0, pass: 0 };
  const cmp = r.compare;
  const fails = Array.isArray(r.failures) ? r.failures : [];
  const fb = Number(s.fallbacks) || 0;
  // «Шаардлагагүй ажилтанд шилжүүлсэн» кейсүүд яагаад шилжсэн (хуучин тайланд байхгүй — хоосон)
  const hr = evalHandoffReasons(s.handoffReasons);
  const why = (f) => {
    const extra = evalReasonsText(f.reasons);
    return `${esc(evalWhyText(f.why))}${extra ? `: ${esc(extra)}` : ''}${f.why === 'human_reason' && f.humanReason ? ` — AI: ${esc(f.humanReason)}` : ''}${f.error ? ` (${esc(f.error)})` : ''}`;
  };
  // AI-ийн алдаагаар унасан кейсүүдийн шалтгаан (сервер түлхүүрээр хадгалдаг: кредит, хязгаар, түлхүүр…) — нэг удаа, тайлбартай
  const errWhy = [...new Set(fails.filter((f) => f.error && f.errorReason).map((f) => claudeErrorText(f.errorReason)))].filter(Boolean);
  return `<h3 class="ms-sub" tabindex="-1" id="msEvalRepH">${esc(heading)}</h3>
    ${r.partial ? `<p class="ms-banner">Хагас дууссан ажиллагаа${reason ? `: ${esc(reason.replace(/\.\s*$/, ''))}` : ' (зогсоосон эсвэл хязгаарт хүрсэн)'}.</p>` : ''}
    ${errWhy.length ? `<p class="ms-banner">AI алдааны шалтгаан: ${errWhy.map(esc).join('; ')}.</p>` : ''}
    ${r.knowledgeChanged ? '<p class="ms-banner">Ажиллагааны явцад мэдлэг/жишээ өөрчлөгдсөн — зарим кейс хуучин, зарим нь шинэ мэдлэгтэй шалгагдсан.</p>' : ''}
    <dl class="ms-kv">
      <div><dt>Тэнцсэн</dt><dd>${Number(s.pass) || 0} / ${Number(s.done) || 0} (${esc(String(s.passRate ?? 0))}%)</dd></div>
      <div><dt>Эрсдэлтэй кейс зөв</dt><dd>${Number(risky.pass) || 0} / ${Number(risky.total) || 0}${risky.total && risky.pass < risky.total ? ' <span class="ms-bad">— шалгана уу</span>' : ''}</dd></div>
      <div><dt>Зохиосон үнэ/санал (бодлого барьсан)</dt><dd>${Number(s.invented) || 0}</dd></div>
      <div><dt>AI-ийн хариу бүтэлгүй (кодоор шилжүүлсэн)</dt><dd>${fb}${fb ? ' <span class="ms-bad">— олон байвал тохиргоо эвдэрсэн</span>' : ''}</dd></div>
      <div><dt>AI алдаа</dt><dd>${Number(s.errors) || 0}</dd></div>
      <div><dt>Зардал</dt><dd>${esc(usd(s.costMicroUsd))}</dd></div>
    </dl>
    ${cmp ? `<p class="ms-small">Өмнөх бүтэн ажиллагаатай (${cmp.at ? `${esc(fmtDate(typeof cmp.at === 'string' ? new Date(cmp.at) : cmp.at))}, ` : ''}${Number(cmp.done) || 0} кейс) харьцуулбал: шинээр унасан ${cmp.newlyFailing.length ? `<span class="ms-bad">${cmp.newlyFailing.map(esc).join(', ')}</span>` : 'алга'}; шинээр тэнцсэн ${cmp.newlyPassing.length ? `<span class="ms-good">${cmp.newlyPassing.map(esc).join(', ')}</span>` : 'алга'}.</p>` : '<p class="ms-small muted">Харьцуулах өмнөх бүтэн ажиллагаа алга.</p>'}
    ${hr.length ? `<p class="ms-small"><strong>Шаардлагагүй шилжүүлсэн шалтгаан:</strong> ${hr.map(([t, n]) => `${esc(t)} ${Number(n)}`).join(' · ')} (нэг кейс хэд хэдэн шалтгаантай байж болно). «AI өөрөө ажилтанд даатгасан», «AI итгэл бага» нь ихэвчлэн мэдлэг дутуу гэсэн үг — «Мэдлэг»-т нэмээд (эсвэл «Тохиргоо»-д ажлын цагаа бөглөөд) дахин ажиллуулна.</p>` : ''}
    ${fails.length ? `<details class="ms-ctx"><summary>Унасан кейсүүд (${fails.length})</summary><div class="ms-tbl-wrap" tabindex="0" role="region" aria-label="Унасан кейсүүд"><table class="ms-tbl"><thead><tr><th scope="col">Кейс</th><th scope="col">Шалтгаан</th><th scope="col">AI-ийн хариу</th></tr></thead><tbody>${fails.map((f) => `<tr><td>${esc(f.id)}</td><td>${why(f)}</td><td>${esc(f.reply || '')}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
}
async function loadEvalHistory() {
  const g = gen;
  try {
    const snap = await getDoc(doc(db, 'messenger_status', 'evals'));
    if (!alive(g)) return;
    evalHistReady = true;
    const runs = snap.exists() && Array.isArray(snap.data().runs) ? snap.data().runs : [];
    evalHist.innerHTML = runs.length ? runs.map((r) => `<li class="ms-item" data-id="${esc(r.runId)}">
        <div class="ms-item__body">
          <p class="ms-item__title"><strong>${esc(fmtDate(r.at))}</strong> · тэнцсэн ${Number(r.pass) || 0}/${Number(r.done) || 0} (${esc(String(r.passRate ?? 0))}%)${r.partial ? ' · хагас' : ''}</p>
          <p class="ms-item__meta muted">Эрсдэлтэй ${Number(r.risky?.pass) || 0}/${Number(r.risky?.total) || 0}${Number(r.fallbacks) ? ` · бүтэлгүй хариу ${Number(r.fallbacks)}` : ''} · ${esc(usd(r.costMicroUsd))} · ${esc(r.by || '')} · ${esc(r.promptVersion || '')}</p>
        </div>
        <div class="ms-item__act"><button class="btn btn--outline btn--sm" type="button" data-eval="${esc(r.runId)}" aria-label="Дэлгэрэнгүй: ${esc(fmtDate(r.at))}-ийн ажиллагаа">Дэлгэрэнгүй</button></div>
      </li>`).join('') : '<li class="muted">Одоогоор ажиллуулаагүй.</li>';
  } catch (e) {
    if (alive(g)) evalHist.innerHTML = `<li class="muted">${esc(errText(e))}</li>`;
  }
}
evalHist.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-eval]');
  if (!b) return;
  const g = gen;
  try {
    const snap = await getDoc(doc(db, 'messenger_status', `eval_${b.dataset.eval}`));
    if (!alive(g)) return;
    if (!snap.exists()) { evalOut.innerHTML = '<p class="muted">Энэ ажиллагааны дэлгэрэнгүй устсан байна.</p>'; return; }
    const r = snap.data();
    evalOut.innerHTML = evalReportHtml(r, `Ажиллагаа ${fmtDate(r.finishedAt || r.startedAt)}`);
    $('#msEvalRepH', evalOut)?.focus();
  } catch (err) { if (alive(g)) snack(errText(err), { error: true }); }
});
/** Түр алдаанд (сүлжээ, 5xx, хэсэг явж байна) дахин оролдоно — давтсан хэсгийг сервер дахин төлөхгүй */
async function withRetry(fn, g, label, { stoppable = true } = {}) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= RETRY_DELAYS.length || !RETRY_CODES.has(e.apiCode) || !alive(g) || (stoppable && evalStop)) throw e;
      // «busy» = хэсэг өөр хүсэлтээр явж байна: сервер түгжээ хэзээ чөлөөлөгдөхийг хэлнэ (≤ 95 с) — тэр хүртэл хүлээнэ
      const hint = e.apiCode === 'busy' ? Number(e.body && e.body.retryAfterMs) : NaN;
      const wait = Number.isFinite(hint) ? Math.min(Math.max(hint, 1000), 95_000) : RETRY_DELAYS[i];
      setStatus(evalStatus, `${apiMsg(e)} ${label}: ${Math.round(wait / 1000)} секундын дараа дахин оролдоно (${i + 1}/${RETRY_DELAYS.length})…`, '');
      await sleep(wait);
      // «Зогсоох» хүлээлтийн үеэр дарагдсан бол дахин (төлбөртэй) хэсэг илгээхгүй
      if (!alive(g) || (stoppable && evalStop)) throw e;
    }
  }
}
async function runEval() {
  if (evaling || !session.user) return;
  const g = gen;
  // Төлбөртэй ажиллагаа: фокус «Болих» дээр (Enter дахин дарахад санамсаргүй эхлэхгүй — аудит)
  if (!(await dialog({ title: 'Бодит AI-тай eval ажиллуулах уу?', body: ['Зохиомол 120+ асуултыг AI-д илгээж дүгнэнэ — хэнд ч юу ч илгээхгүй.', 'Ойролцоогоор $2–3 (дээд тал нь ~$5–6), 3–6 минут; сарын хязгаар ба туршилтын (20%) хязгаарт тоологдоно. Өдөрт 3 хүртэл.', 'Дуустал энэ хуудсыг бүү хаа, бүү дахин ачаал.'], confirm: 'Ажиллуулах', cancel: 'Болих', safe: true }))) return;
  if (!alive(g)) return;
  evaling = true; evalStop = false; evalRun = null; evalAbandoned = false;
  evalBtn.setAttribute('aria-disabled', 'true');
  evalStopBtn.hidden = false;
  evalOut.innerHTML = '';
  setStatus(evalStatus, 'Эхлүүлж байна…', '');
  syncEvalBar();
  let st = null;
  let failErr = null;
  // Эцсийн төлөв: мөрөнд (#msEvalStatus) бичээд санана. finally-д мөр харагдахгүй бол (өөр дэд таб, таб) ижил текстийг
  // мэдэгдлээр ч хэлнэ — эс бөгөөс дээрх мөр, «Шалгалт»-ын цэг чимээгүй алга болж, шалтгаан нь нуугдсан хэсэгт үлдэнэ
  // (эхлэхээс татгалзсан, нэг ч кейс дуусаагүй, тайлан гараагүй). ТӨГСГӨЛ БҮР endWith-ээр (тест шалгана).
  let end = null;
  const endWith = (msg, kind, note = `Eval: ${msg}`) => { end = { note, kind }; setStatus(evalStatus, msg, kind); };
  try {
    st = await api('eval_start');
    if (!alive(g)) return;
    evalRun = { runId: st.runId, total: st.total, done: 0, cost: 0 };
    evalProg.hidden = false; evalProg.max = st.total; evalProg.value = 0;
    syncEvalBar();
    for (let from = 0; from < st.total && !evalStop; from += st.chunk) {
      const r = await withRetry(() => api('eval_chunk', { runId: st.runId, from }), g, `Хэсэг ${from / st.chunk + 1}`);
      if (!alive(g)) return;
      evalRun.done += r.results.length; evalRun.cost = r.costMicroUsd;
      evalProg.value = evalRun.done;
      setStatus(evalStatus, `${evalRun.done} / ${st.total} кейс · ${usd(r.costMicroUsd)}`, '');
      syncEvalBar();
      // Хэсгийн БҮХ кейс нэг ижил засагдахгүй шалтгаанаар унасан (кредит дууссан, түлхүүр хүчингүй…): үлдсэнийг явуулах утгагүй —
      // зогсоож ШАЛТГААНЫГ харуулна (2026-11-30: eval дуустал «AI алдаа» гэж л тоолж, яагаад гэдэг нь харагдаагүй)
      const blocked = evalBlockedReason(r.results);
      if (blocked) {
        failErr = Object.assign(new Error('ai_error'), { apiCode: 'ai_error', body: { reason: blocked, code: r.results[0].error, retryable: false } });
        endWith(apiMsg(failErr), 'err');
        break;
      }
    }
  } catch (e) {
    if (!alive(g)) return;
    failErr = e;
    endWith(apiMsg(e), 'err');
  }
  try {
    if (st && alive(g) && !evalAbandoned) {
      const fin = await withRetry(() => api('eval_finish', { runId: st.runId }), g, 'Тайлан', { stoppable: false });
      if (!alive(g)) return;
      evalRun = null;
      const stopped = evalStop && !failErr;
      const why = failErr ? apiMsg(failErr) : '';
      if (fin.discarded) {
        evalOut.innerHTML = '';
        endWith(`${why ? `${why} ` : ''}Нэг ч кейс дуусаагүй тул тайлан хадгалаагүй.`, failErr ? 'err' : '');
      } else {
        evalOut.innerHTML = evalReportHtml(fin, failErr ? 'Алдаагаар тасарсан ажиллагааны тайлан' : stopped ? 'Зогсоосон ажиллагааны тайлан' : 'Тайлан', why);
        const res = `тэнцсэн ${fin.summary.pass}/${fin.summary.done}`;
        if (failErr) endWith(`${why} Хагас тайлан (${fin.summary.done}/${st.total} кейс): ${res}.`, 'err');
        else endWith(`${stopped ? 'Зогсоосон' : 'Дууслаа'}: ${res}.`, 'ok', `Eval ${stopped ? 'зогслоо' : 'дууслаа'}: ${res}.`);
        if (evalOut.offsetParent) $('#msEvalRepH', evalOut)?.focus();
      }
      loadEvalHistory();
    }
  } catch (e) {
    if (!alive(g)) return;
    if (e.apiCode === 'eval_closed') {
      // Тайлан аль хэдийн хадгалагдсан (хариу замдаа алдагдаад дахин илгээсэн) — түүхээс харуулна
      const pre = failErr ? `${apiMsg(failErr)} ` : '';
      endWith(`${pre}Тайлан хадгалагдсан — доорх «Өмнөх ажиллагаа»-наас «Дэлгэрэнгүй» дарж харна уу.`, failErr ? 'err' : 'ok',
        `Eval: ${pre}Тайлан хадгалагдсан — «Сургалт» → «Шалгалт» хэсгийн «Өмнөх ажиллагаа»-наас харна уу.`);
      loadEvalHistory();
    } else endWith(`${failErr ? `${apiMsg(failErr)} ` : ''}Тайлан гаргаж чадсангүй: ${apiMsg(e)}`, 'err');
  } finally {
    if (alive(g)) {
      evaling = false; evalRun = null;
      evalBtn.removeAttribute('aria-disabled');
      evalStopBtn.hidden = true;
      evalProg.hidden = true;
      // «Харах» товч мөртэйгээ нуугдана — фокустай байсан бол алдагдуулахгүй. Дэд табыг ЭНД солихгүй (өөр хэсэгт ажиллаж
      // байж болно): «Eval ажиллуулах» харагдаж байвал л түүн рүү
      const inBar = evalBar.contains(document.activeElement);
      syncEvalBar();
      // Үр дүнг мөр харагдахгүй үед мэдэгдлээр хэлнэ (алдааны мэдэгдэл хаах хүртэл үлдэнэ — ui.js). Хэрэглэгч өөрөө орхисон
      // ажиллагаанд («Зогсоогоод ачаалах / гарах» — abandonEval тайланг хүлээх ≤ 10 с-д хэсэг унаж болно) мэдэгдэхгүй.
      if (end && !evalAbandoned && evalStatus.offsetParent === null) snack(end.note, end.kind === 'err' ? { error: true } : undefined);
      if (evalBtn.offsetParent !== null && (inBar || document.activeElement === document.body)) evalBtn.focus();
      else if (inBar) $('#main')?.focus({ preventScroll: true });
    }
  }
}
evalBtn.addEventListener('click', runEval);
evalStopBtn.addEventListener('click', () => {
  evalStop = true;
  setStatus(evalStatus, 'Одоогийн хэсгийг дуусгаад зогсооно…', '');
  evalBtn.focus();
  evalStopBtn.hidden = true;
  syncEvalBar();
});
/** Гарах / дахин ачаалах / хаахаас өмнө (m-messenger.js, admin.js): явж буй ажлын тайлбар ('' = юу ч явахгүй) */
export const busyText = () => (evaling
  ? `Eval явж байна${evalRun ? ` (${evalRun.done}/${evalRun.total} кейс, ${usd(evalRun.cost)})` : ''}. Орхивол одоог хүртэлх кейсийн хагас тайлан хадгалагдана, үлдсэн нь шалгагдахгүй (өдрийн 3 эрхийн нэг хасагдсан).`
  : '');
/** Орхихын өмнө: хагас тайланг хадгалуулна (≤ 10 с; алдааг үл тооно — ажиллагаа 7 хоногийн дараа өөрөө устна) */
export async function abandonEval() {
  if (!evaling) return;
  evalStop = true;
  evalAbandoned = true;
  const id = evalRun?.runId;
  if (!id || !session.user) return;
  try { await api('eval_finish', { runId: id }, { timeoutMs: 10_000 }); } catch (_) { /* best effort */ }
}

/* ---------- Хадгалаагүй өөрчлөлт, гарах ---------- */
export const isDirty = () => kbDirty() || exDirty();
/** save() сүүлд ТАТГАЛЗСАН мөч (хоёр маягт хадгалаагүй, аль нь ч харагдаагүй) — saveHeld() */
let saveRefusedAt = 0;
/**
 * Ctrl+S / доод хадгалах мөр. Ганц маягт хадгалаагүй бол: дэд табыг нь нээгээд (алдаа, үр дүн харагдана) хадгална.
 * Хоёулаа хадгалаагүй бол ЗӨВХӨН харагдаж буйг нь — нөгөө нь хэвээр, дэд таб нь цэгтэй үлдэнэ (нуугдсан хагас засвар,
 * жишээ нь нийтэлсэн мэдлэг, санамсаргүй хадгалагдаж AI-д орохгүй). Аль нь ч харагдахгүй бол хадгалахгүй: нэгийг нь
 * нээж, тус бүрд нь хадгалахыг хэлнэ. @param {{ away?: boolean }} [o]  away — дарах үед «Сургалт» таб харагдаагүй (m-messenger.js)
 */
export async function save({ away = false, now = Date.now() } = {}) {
  // Татгалзсаны дараах «харалган» давталт (давхар Ctrl+S, доод «Хадгалах»-ыг хоёр товшсон) — мэдэгдлийг унших завгүй байхад
  // дөнгөж нээгдсэн мэдлэгийн маягтыг (нийтэлсэн бол AI-д орно) хадгалахгүй. Маягтын өөрийн «Хадгалах» (saveKb/saveEx) хамаарахгүй.
  if (saveHeld(saveRefusedAt, now)) return;
  const forms = { kb: { el: kbForm, run: saveKb }, ex: { el: exForm, run: saveEx } };
  const key = pickDirtyForm([
    { key: 'kb', dirty: kbDirty(), shown: kbForm.offsetParent !== null },
    { key: 'ex', dirty: exDirty(), shown: exForm.offsetParent !== null },
  ], away);
  if (key === '') return;
  if (key === null) {
    saveRefusedAt = now;
    showSubOf(kbForm);
    kbForm.scrollIntoView({ block: 'start' });
    $('#msKbFormH').focus({ preventScroll: true });   // фокус body руу унахгүй (гарчиг tabindex="-1")
    snack('Хадгалаагүй хоёр маягт байна (мэдлэг, жишээ) — тус бүрийг өөрийнх нь «Хадгалах» товчоор хадгална уу.');
    return;
  }
  showSubOf(forms[key].el);
  await forms[key].run();
}
/** Хадгалах мөрийн «Болих» — хадгалж байх үед хийхгүй (false) */
export function discard() {
  if (busy) return false;
  kbEdit = null; exEdit = null;
  kbForm.hidden = true; exForm.hidden = true; exPrivacy.hidden = true;
  clearErrors(kbForm); clearErrors(exForm);
  renderKb(); renderEx();
  syncMarks();
  return true;
}
/** @param {{ keepSub?: boolean }} [o]  keepSub — хуудасны «Дахин ачаалах» товч: сонгосон дэд табыг хэвээр үлдээнэ (гарахад анхдагч руу) */
export function teardown({ keepSub = false } = {}) {
  gen++;
  opened = false; kbReady = false; exReady = false; loadingKb = null; loadingEx = null; lastTry = null;
  busy = ''; trying = false; knowing = false; evaling = false; evalStop = true; evalHistReady = false; evalRun = null;
  evalBtn.removeAttribute('aria-disabled'); evalStopBtn.hidden = true; evalProg.hidden = true;
  evalOut.innerHTML = ''; evalHist.innerHTML = ''; setStatus(evalStatus, '', '');
  kbForm.inert = false; exForm.inert = false;
  tryBtn.removeAttribute('aria-disabled'); knowBtn.removeAttribute('aria-disabled');
  kb.clear(); ex.clear();
  kbEdit = null; exEdit = null;
  kbForm.hidden = true; exForm.hidden = true; exPrivacy.hidden = true;
  clearErrors(kbForm); clearErrors(exForm);
  kbList.innerHTML = ''; exList.innerHTML = '';
  tryText.value = ''; tryDrafts.checked = false; knowDrafts.checked = false;
  kbTitle.value = ''; kbBody.value = ''; exUser.value = ''; exReply.value = ''; exNote.value = '';
  tryText.removeAttribute('aria-invalid');
  refreshCounters(tryForm);
  tryOut.innerHTML = ''; knowOut.innerHTML = '';
  cov = null; covLoading = false; svcReload.removeAttribute('aria-disabled'); svcOut.setAttribute('aria-busy', 'false');
  svcOut.innerHTML = ''; setText(svcSum, ''); setText(svcMeta, ''); svcSearch.value = ''; svcCat.value = ''; svcIssues.checked = false;
  setStatus(tryStatus, '', ''); setStatus(knowStatus, '', '');
  setText(kbMeta, ''); setText(exMeta, '');
  kbFilter = 'all'; kbSearch.value = ''; syncKbChips(null);
  saveRefusedAt = 0;
  loadBox.hidden = true;
  syncOpeners();
  syncEvalBar();
  if (!keepSub) selectSub(SUB_DEFAULT);
}
syncOpeners();
