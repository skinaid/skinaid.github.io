/* ==========================================================================
   SKIN AID — admin/m-content.js («Нүүр хуудас» засварлагч)
   Нүүр хуудасны зочдод харагддаг бүх хэсгийн бичвэр, зураг, холбоос → public_content/home.
   Зүүн талд: хэсгүүд (нэг нь нээлттэй) + талбарууд. Баруун талд: сайтын шууд харагдац (утас / компьютер).
   Талбарт бичих бүрд харагдац шинэчлэгдэнэ; талбарт фокуслахад харагдац дээр тэр хэсэг тодорно;
   харагдац дээр дарахад засах талбар нь нээгдэнэ. Зураг: файл сонгох эсвэл чирж оруулах (image-upload.js).
   Өгөгдлийн хэлбэр, шалгалт, сайтад хэрэглэх логик = assets/js/site-content.js (өөрчлөгдөөгүй).
   «Видео бичлэг»: бичлэгийг утас / компьютерээс шууд оруулна (video-upload.js → хадгалах сан). Оруулсан бичлэг
   хадгалахдаа тусдаа түлхүүрт (`video-extra`) бичигдэнэ — site-content.js videosToStored / videosToMemory; энд
   baseline, draft хоёр ҮРГЭЛЖ ажлын хэлбэртэй (бүтэн жагсаалт), зөвхөн original.raw хадгалсан хэлбэртэй.
   ========================================================================== */
import { uploadControl, openPhotoPicker, setImageValue, queueImage, imagePreview, queuedImages, writeImages, clearImageUploads } from './image-upload.js?v=bf8c90c8';
import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { $, $$, db, session, errText } from './core.js?v=2c361933';
import { registerForm, refreshDirty, snack, dialog } from './ui.js?v=00e79e4b';
import { contentFields, parseContent, safeValue, pageKey, MAX_PAYLOAD, MAX_VALUE, FAQ_KEY, faqItems, validFaq, VIDEO_KEY, MAX_VIDEOS, youtubeId, localVideo, hostedVideo, hostedVideoId, videoPoster, videoItems, validVideos, validVideoList, videosToMemory, videosToStored, applyVideos, applyContent, applyFaq, cardLists, validCards, applyCards, restoreContent } from '../assets/js/site-content.js?v=19d78197';
import { findClaims } from './claims.js?v=b71d5c91';
import { createVideoJob, videoStatus, verifyVideos, deleteVideos } from './video-upload.js?v=1aca28ba';
import { videoErrorText, canResend, progressOf, deleteOutcome, deleteText } from './video-rules.js?v=60e6be02';

const PATH = '/';
const form = $('#contentForm');
const sections = $('#contentSections');
const status = $('#contentStatus');
const saveButton = $('#contentSave');
const discardButton = $('#contentDiscard');
const retry = $('#contentRetry');
const search = $('#contentSearch');
const searchNote = $('#contentSearchNote');
const previewBox = $('#contentPreviewBox');
const stage = $('#contentStage');
const frame = $('#contentFrame');

let fields = [];
let baseline = {};
let draft = {};
let original = null;
const faqList = { key: FAQ_KEY, group: 'Түгээмэл асуулт', name: 'Асуулт', fields: [['question', 'Асуулт'], ['answer', 'Хариулт']] };
const videoList = { key: VIDEO_KEY, group: 'Видео бичлэг', name: 'Бичлэг', fields: [['url', 'YouTube холбоос (эсвэл сайтын бичлэг)'], ['title', 'Гарчиг', true]] };
/** Жагсаалт бүрийн шалгалт (site-content.js) — ажлын хэлбэрт: бичлэгийн жагсаалтад оруулсан бичлэг орно */
const validOf = (spec) => spec === faqList ? validFaq : spec === videoList ? validVideoList : (items) => validCards(spec, items);
let lists = [];
let listDefaults = {};
let sourceDoc = null;
let ready = false;
let loading = false;
let saving = false;
let generation = 0;
/** id → { field, row, input, reset, section } */
const rows = new Map();
/** Гүйдэг мөрийн давхар хуулбар (aria-hidden): нэг талбараар хоёуланг нь засна. id → [давхар талбар] */
const twins = new Map();
/** хэсгийн нэр → { el: details, badge, first: эхний талбарын id, lists: [spec] } */
const groups = new Map();

/** Өөр цэсээс засдаг хэсгүүд — тухайн хэсгийн дотор холбоосоор заана */
const ELSEWHERE = {
  'Эхний дэлгэц': ['#/home/hero', 'Гарчиг, тайлбар, товч, тоон үзүүлэлтийг «Эхний баннер» засварлагчаас засна'],
  'Зөвлөгөө': ['#/home/hero', 'Зөвлөгөөний картуудыг «Эхний баннер ба зөвлөгөөний карт» засварлагчаас засна'],
  'Үйлчилгээний жагсаалт': ['#/catalog', 'Үйлчилгээний нэр, үнийг «Үйлчилгээ / Багц» цэсээс засна'],
  'Урамшуулал': ['#/catalog', 'Багцын нэр, үнийг «Үйлчилгээ / Багц» цэсээс засна'],
  'Холбоо барих': ['#/settings', 'Утас, имэйл, ажлын цагийг «Тохиргоо» цэсээс засна'],
};
const PRIMARY = new Set(['text', 'src']);
const SITE_CARD = '.svc,.testi,.step,.pack,.feat';
const EXTRA_NAME = { href: 'холбоос', alt: 'зургийн тайлбар', placeholder: 'талбарын жишээ', title: 'тайлбар', map: 'газрын зураг', position: 'дараалал', content: 'хайлтын мэдээлэл' };

const valueOf = (field, values) => Object.hasOwn(values, field.id) ? values[field.id] : field.value;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const listValue = (values, spec) => values[spec.key] ?? listDefaults[spec.key];
const listDirty = (spec) => !same(listValue(draft, spec), listValue(baseline, spec));
const fieldDirty = (field) => valueOf(field, draft) !== valueOf(field, baseline);
const dirty = () => ready && (lists.some(listDirty) || fields.some(fieldDirty));
const ref = doc(db, 'public_content', pageKey(PATH));
const message = (text) => { status.textContent = text; };
const lock = () => {
  sections.inert = !ready || saving;
  search.disabled = !ready;
  saveButton.disabled = !ready || saving || !!videoRun;
  retry.disabled = loading || saving;
};
const photos = window.SKINAID_HOME_DATA?.photos || [];
for (const photo of photos) $('#contentPhotos').append(new Option('/' + photo.replace(/^\//, '')));
for (const video of window.SKINAID_HOME_DATA?.videos || []) $('#contentVideos').append(new Option(video));

function make(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}
function button(label, action, disabled = false, cls = 'btn btn--outline btn--sm') {
  const el = make('button', cls, label);
  el.type = 'button';
  el.disabled = disabled;
  el.addEventListener('click', action);
  return el;
}
const openAll = (el) => { for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; };

/* ---------- «Бичлэг оруулах» (video-upload.js) ----------
   Нэг самбар (товч, явц, мэдэгдэл): хэсгүүдийг дахин зурахад (render, «Болих», хайлт) ижил зангилаа нь шилжинэ, ажил тасрахгүй.
   Мөрүүдэд түр талбар нэмэхгүй (мөрийг JSON-оор харьцуулдаг): явц энд, файлын бүртгэл доорх хоёр олонлогт. */
let videoService = null;         // { ok: true, limits } | { ok: false, code } — сервер бэлэн эсэх (ачаалах бүрд асууна)
let videoJob = null;             // явж буй, эсвэл «Дахин илгээх» хүлээж буй ажил
let videoRun = null;             // run() нь дуусаагүй ажил (= яг одоо боловсруулж / илгээж байна)
let videoNotice = null;          // { text, error } — сүүлийн үр дүн
let videoRedraw = null;          // «Бичлэгүүд» жагсаалтыг дахин зурах (renderList тогтооно)
let videoShown = '';
const freshVideos = new Set();   // энэ удаа оруулж, шалгагдсан, хараахан хадгалаагүй байж болох файлын дугаар
const staleVideos = new Set();   // хадгалах сангаас арилгах ёстой (устгаж байгаа, эсвэл чадаагүй) файлын дугаар — дахин оролдоно
const deletingVideos = new Map(); // яг одоо устгах хүсэлт явж буй файл → хүсэлтийн тоо: анхааруулга эдгээрийг тоолохгүй
const hostedIds = (items) => (items || []).map((item) => hostedVideoId(item && item.url)).filter(Boolean);
const VIDEO_WAIT = 'Бичлэг оруулж дуусаагүй байна. Дуусахыг хүлээх эсвэл «Болих» дарсны дараа хадгална уу.';
const VIDEO_NOTE = {
  on: 'Утас эсвэл компьютерээсээ бичлэгээ сонгоно: 3 минут хүртэл, босоо бичлэг тохиромжтой. Автоматаар жижигрүүлж, нүүр зургийг нь гаргаад жагсаалтын эхэнд нэмнэ.',
  off: 'Бичлэг шууд оруулах боломж хараахан идэвхжээгүй байна (хадгалах сан холбогдоогүй). Одоохондоо YouTube холбоосоор нэмнэ.',
};

const videoPanel = make('div', 'ce-upload');
const videoFile = make('input');
videoFile.type = 'file';
videoFile.accept = 'video/*';
videoFile.hidden = true;
videoFile.tabIndex = -1;
const videoAdd = button('Бичлэг оруулах', () => videoFile.click(), false, 'btn btn--primary');
const videoLink = button('Холбоосоор нэмэх (YouTube)', () => addVideoLink(), false, 'btn btn--ghost btn--sm');
// Сервер бэлэн эсэхийг шалгаж чадаагүй үед л харагдана (сүлжээ тасарсан г.м.) — хуудсаа дахин ачаалалгүй дахин асууна
const videoRecheck = button('Дахин шалгах', () => { videoService = null; paintVideoPanel(); loadVideoService(); }, false, 'btn btn--ghost btn--sm');
const videoNote = make('p', 'hint');
const videoBar = make('progress', 'ce-upload__bar');
videoBar.max = 100;
videoBar.value = 0;
videoBar.setAttribute('aria-label', 'Бичлэг оруулах явц');
const videoText = make('p', 'hint ce-upload__text');
videoText.setAttribute('role', 'status');
const videoResend = button('Дахин илгээх', () => runVideo(), false, 'btn btn--primary btn--sm');
const videoCancel = button('Болих', () => cancelVideo());
const videoJobActions = make('div', 'actions');
const videoWarnBox = make('div', 'ce-upload__warn');
const videoWarn = make('p', 'hint is-err');
{
  const head = make('div', 'actions');
  head.append(videoAdd, videoLink, videoRecheck, videoFile);
  videoJobActions.append(videoResend, videoCancel);
  videoWarnBox.append(videoWarn, button('Дахин оролдох', async () => {
    const id = generation;
    const result = await removeVideoFiles([...staleVideos]);
    if (result.done && id === generation) message(deleteText(result.gone, result.used));
  }));
  videoPanel.append(head, videoNote, videoBar, videoText, videoJobActions, videoWarnBox);
}
videoFile.addEventListener('change', () => {
  const file = videoFile.files && videoFile.files[0];
  videoFile.value = '';   // ижил файлыг дахин сонгож болно
  if (file) startVideo(file);
});

function paintVideoPanel() {
  const full = (listValue(draft, videoList) || []).length >= MAX_VIDEOS;
  const on = !!(videoService && videoService.ok);
  const busy = !!videoRun;
  videoAdd.hidden = !on;
  videoAdd.disabled = !ready || busy || !!videoJob || full;
  videoLink.disabled = !ready || busy || full;
  videoBar.hidden = !busy;
  videoJobActions.hidden = !videoJob;
  videoResend.hidden = busy;
  if (!busy) {
    videoShown = '';
    videoText.textContent = videoNotice ? videoNotice.text : '';
    videoText.classList.toggle('is-err', !!(videoNotice && videoNotice.error));
  }
  const quiet = !videoService || on || videoService.code === 'not_configured' || videoService.code === 'no_server';
  const why = quiet ? '' : videoErrorText(videoService.code);
  videoNote.textContent = !videoService ? '' : on ? (full ? videoErrorText('list_full') : VIDEO_NOTE.on)
    : videoService.code === 'not_configured' ? VIDEO_NOTE.off
      : videoService.code === 'no_server' ? '' : 'Бичлэг шууд оруулах боломжийг шалгаж чадсангүй.' + (why === videoErrorText('') ? '' : ' ' + why);
  videoNote.hidden = !videoNote.textContent;
  videoRecheck.hidden = quiet;
  // Анхааруулга зөвхөн хүсэлт нь БҮТЭЛГҮЙТСЭН файлд (хүсэлт явж байх 2–3 секундэд «чадсангүй» гэж харуулахгүй)
  const failed = [...staleVideos].filter((one) => !deletingVideos.has(one)).length;
  videoWarnBox.hidden = !failed;
  videoWarn.textContent = failed ? 'Жагсаалтаас хассан ' + failed + ' бичлэгийн файлыг хадгалах сангаас арилгаж чадсангүй. Сүлжээгээ шалгаад «Дахин оролдох» дарна уу (эс бөгөөс 3 хоногийн дотор автоматаар устна).' : '';
}

/** Явцын мөр. Хувийг зураас нарийн харуулна; бичвэр (дэлгэц уншигч уншдаг) шат солигдох болон 10% тутамд л шинэчлэгдэнэ. */
function showVideoProgress(phase, fraction, converting) {
  const tenth = Math.floor((Number.isFinite(fraction) ? fraction : 0) * 10) / 10;
  videoBar.value = Math.round(progressOf(phase, fraction, converting).value * 100);
  const key = phase + ':' + tenth;
  if (key === videoShown) return;
  videoShown = key;
  videoText.textContent = progressOf(phase, tenth, converting).text;
  videoText.classList.remove('is-err');
}

async function loadVideoService() {
  const id = generation;
  const result = await videoStatus();
  if (id !== generation) return;
  videoService = result;
  paintVideoPanel();
}

/** Сайтын хадгалсан жагсаалтад ороогүй файлуудыг хадгалах сангаас арилгана (ашиглагдаж буйг сервер өөрөө үлдээнэ).
 *  Бүтэлгүйтсэн нь staleVideos-д үлдэж анхааруулга гарна; дараагийн хадгалалт болон «Дахин оролдох» дахин оролдоно.
 *  → { done: бүх файлд хариу ирсэн, gone: устсан тоо, used: сайтад ашиглагдаж байгаа тул сервер үлдээсэн тоо } */
async function removeVideoFiles(ids) {
  const list = [...new Set(ids)];
  if (!list.length) return { done: true, gone: 0, used: 0 };
  const id = generation;
  for (const one of list) { freshVideos.delete(one); staleVideos.add(one); deletingVideos.set(one, (deletingVideos.get(one) || 0) + 1); }
  let outcome = null;
  try { outcome = deleteOutcome(list, await deleteVideos(list)); } catch (_) { /* staleVideos-д үлдэнэ */ }
  if (id !== generation) return { done: false, gone: 0, used: 0 };   // гарсан (reset бүртгэлийг цэвэрлэсэн)
  for (const one of list) {
    const left = (deletingVideos.get(one) || 1) - 1;
    if (left) deletingVideos.set(one, left); else deletingVideos.delete(one);
  }
  // Хариу ирсэн файл бүр «арилгах ёстой» бүртгэлээс гарна: устсан, эсвэл хадгалсан жагсаалтад ашиглагдаж байгаа (= арилгах ёсгүй)
  if (outcome) for (const one of [...outcome.gone, ...outcome.used]) staleVideos.delete(one);
  paintVideoPanel();
  return { done: !!outcome && !outcome.pending.length, gone: outcome ? outcome.gone.length : 0, used: outcome ? outcome.used.length : 0 };
}

/** Энэ удаа оруулсан боловч жагсаалтад (ноорог, хадгалсан аль алинд) үлдээгүй файлыг тэр дор нь арилгана */
function dropUnusedVideos() {
  const kept = new Set([...hostedIds(listValue(draft, videoList)), ...hostedIds(listValue(baseline, videoList))]);
  clearVideoDone();
  removeVideoFiles([...freshVideos].filter((one) => !kept.has(one)));
}
/** «Бэлэн. Гарчгаа бичээд…» мэдэгдэл: хадгалсан, мөрийг хассан, жагсаалтыг сольсны дараа хүчингүй (алдааны мэдэгдэл үлдэнэ) */
function clearVideoDone() {
  if (!videoNotice || videoNotice.error || videoRun) return;
  videoNotice = null;
  paintVideoPanel();
}

/** Явж буй ажлыг зогсооно (хагас очсон файлыг ажил өөрөө арилгана) */
function stopVideo() {
  if (videoJob) videoJob.cancel();
  videoJob = videoRun = videoNotice = null;
  clearVideoWait();
}
/** «Бичлэг оруулж дуусаагүй» гэсэн хадгалалтын мэдэгдэл ажил дуусмагц (болиулмагц) хүчингүй болно */
function clearVideoWait() {
  if (status.textContent === VIDEO_WAIT) message('');
}
function cancelVideo() {
  stopVideo();
  lock();
  paintVideoPanel();
  refreshDirty();
}

function startVideo(file) {
  if (!ready || saving || videoRun || videoJob) return;
  if ((listValue(draft, videoList) || []).length >= MAX_VIDEOS) {
    videoNotice = { text: videoErrorText('list_full'), error: true };
    paintVideoPanel();
    return;
  }
  const job = videoJob = createVideoJob(file, (phase, fraction, converting) => { if (videoRun === job) showVideoProgress(phase, fraction, converting); });
  runVideo();
}

async function runVideo() {
  const job = videoJob;
  if (!job || videoRun || saving || !ready) return;
  // «Дахин илгээх» хүлээх хооронд жагсаалт дүүрсэн байж болно (холбоосоор нэмсэн): ажил хэвээр, мөр хассаны дараа дахин дарна
  if ((listValue(draft, videoList) || []).length >= MAX_VIDEOS) {
    videoNotice = { text: videoErrorText('list_full'), error: true };
    paintVideoPanel();
    return;
  }
  videoRun = job;
  videoNotice = null;
  lock();
  paintVideoPanel();
  refreshDirty();
  let result = null, failure = null;
  try { result = await job.run(); } catch (error) { failure = (error && error.code) || 'upload_failed'; }
  if (videoRun !== job) {   // энэ хооронд болиулсан, «Болих» дарсан, гарсан: үр дүнг хэрэглэхгүй
    if (result) deleteVideos([result.id]).catch(() => {});
    return;
  }
  videoRun = null;
  clearVideoWait();
  if (result && !(hostedVideo(result.url) && hostedVideoId(result.url) === result.id)) {   // сайт танихгүй хаяг: мөр нэмбэл хадгалагдахгүй
    removeVideoFiles([result.id]);
    result = null;
    failure = 'store_url';
  }
  if (result) {
    videoJob = null;
    freshVideos.add(result.id);
    videoNotice = { text: progressOf('done').text, error: false };
    addUploadedVideo(result.url);
  } else {
    if (failure === 'cancelled' || !(job.prepared && canResend(failure))) videoJob = null;   // үгүй бол «Дахин илгээх» хүлээнэ
    videoNotice = failure === 'cancelled' ? null : { text: videoErrorText(failure), error: true };
  }
  lock();
  paintVideoPanel();
  updateState();
  refreshDirty();
}

/** «Бичлэгүүд»-ийг дахин зурна; хэрэглэгч аль нэг мөрөнд бичиж байсан бол фокус, курсор нь хэвээр (shift = дээр нь нэмэгдсэн мөр) */
function redrawVideos(shift = 0) {
  if (!videoRedraw) return;
  const editor = document.getElementById('editor-' + VIDEO_KEY);
  const active = document.activeElement;
  const row = editor && active && editor.contains(active) ? active.closest('fieldset') : null;
  const controls = 'input, textarea, button';
  let at = null;
  if (row) {
    at = { row: [...editor.querySelectorAll('fieldset')].indexOf(row) + shift, field: [...row.querySelectorAll(controls)].indexOf(active) };
    try { at.start = active.selectionStart; at.end = active.selectionEnd; } catch (_) { /* сонголтгүй талбар */ }
  }
  videoRedraw();
  const next = at && editor.querySelectorAll('fieldset')[at.row]?.querySelectorAll(controls)[at.field];
  if (!next) return;
  next.focus({ preventScroll: true });
  try { if (at.start != null) next.setSelectionRange(at.start, at.end); } catch (_) { /* товч, чагт */ }
}

function addUploadedVideo(url) {
  const items = draft[VIDEO_KEY] ??= structuredClone(listDefaults[VIDEO_KEY]);
  const active = document.activeElement;
  const idle = !active || active === document.body || videoPanel.contains(active);
  items.unshift({ url, title: '', hidden: false });
  redrawVideos(1);
  // Өөр талбарт бичиж байгаагүй бол шинэ мөрийн «Гарчиг» руу
  if (idle) document.getElementById('editor-' + VIDEO_KEY)?.querySelector('fieldset input:not([type="checkbox"])')?.focus({ preventScroll: true });
}

function addVideoLink() {
  if (!ready || videoRun || !videoRedraw) return;
  const items = draft[VIDEO_KEY] ??= structuredClone(listDefaults[VIDEO_KEY]);
  if (items.length >= MAX_VIDEOS) return;
  items.unshift({ url: '', title: '', hidden: false });   // оруулсан бичлэгтэй адил эхэнд: шинэ мөр товчны яг доор харагдана
  videoRedraw(0);
}

/* ---------- Шууд харагдац (iframe) ---------- */
const PREVIEW_CSS = `
  html { scroll-behavior: auto !important; }
  .reveal, .reveal.is-pending { opacity: 1 !important; transform: none !important; }
  [data-ed] { cursor: pointer; }
  [data-ed]:hover { outline: 2px dashed #9674b8; outline-offset: 3px; }
  [data-ed-on] { outline: 3px solid #c9a46a !important; outline-offset: 3px; border-radius: 4px; }
  .ce-map { display: grid; place-items: center; min-height: 220px; background: #ede6f5; color: #4a4356; font: 600 14px system-ui; border-radius: 20px; }
`;
let frameReady = null;
let previewEls = new Map();
let activeId = null;
let previewTimer = 0;
let device = 'phone';
let focusing = false;   // focusField ажиллаж байна — хэсэг нээгдэхэд эхний талбар руу үсрэхгүй

function initFrame() {
  if (frameReady) return frameReady;
  const id = generation;
  frameReady = new Promise((resolve) => {
    const head = sourceDoc.head.cloneNode(true);
    head.querySelectorAll('script,link:not([rel="stylesheet"]),base,meta[http-equiv],noscript').forEach((el) => el.remove());
    // Фонтын «media=print + onload» заль скриптгүй орчинд ажиллахгүй — шууд идэвхжүүлнэ
    for (const link of head.querySelectorAll('link[onload]')) { link.removeAttribute('onload'); link.setAttribute('media', 'all'); }
    const root = sourceDoc.documentElement.cloneNode(false);
    root.innerHTML = '<head><meta http-equiv="Content-Security-Policy" content="script-src \'none\'; object-src \'none\'; frame-src \'none\'">' +
      '<base href="' + new URL(PATH, location.origin).href + '">' + head.innerHTML + '<style>' + PREVIEW_CSS + '</style></head><body></body>';
    frame.addEventListener('load', () => {
      if (id !== generation) return;
      const fdoc = frame.contentDocument;
      // Харагдац дээр дарахад: холбоос нээхгүй, харин засах талбар руу очно
      fdoc.addEventListener('click', (event) => {
        event.preventDefault();
        let node = event.target.nodeType === 1 ? event.target : event.target.parentElement;
        let hit = node?.closest('[data-ed]');
        for (; node && !hit; node = node.parentElement) hit = node.querySelector('[data-ed]');
        if (hit) focusField(hit.dataset.ed, { fromPreview: true });
      });
      fdoc.addEventListener('submit', (event) => event.preventDefault());
      resolve();
    }, { once: true });
    frame.srcdoc = '<!doctype html>' + root.outerHTML;
  });
  return frameReady;
}

async function renderPreview() {
  clearTimeout(previewTimer);
  if (!ready || !sourceDoc) return;
  const id = generation;
  await initFrame();
  if (id !== generation || !ready) return;
  const copy = sourceDoc.cloneNode(true);
  const copyFields = contentFields(copy, PATH);
  const els = new Map();
  for (const field of copyFields) {
    els.set(field.id, field.el);
    if (PRIMARY.has(field.kind) && !field.el.closest('head') && !field.el.dataset.ed) field.el.dataset.ed = field.id;
  }
  applyContent(copyFields, draft);
  for (const list of cardLists) applyCards(copy, list, draft[list.key]);
  if (draft[FAQ_KEY]) applyFaq(copy, draft[FAQ_KEY]);
  applyVideos(copy, (listValue(draft, videoList) || []).filter((item) => validVideoList([item])).slice(0, MAX_VIDEOS));   // бичиж дуусаагүй мөрийг алгасна
  for (const img of copy.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src');
    const local = imagePreview(src);
    if (local !== src) { img.removeAttribute('srcset'); img.setAttribute('src', local); }
  }
  const booking = copy.querySelector('#ubForm');
  const intro = booking?.querySelector('[data-ub-intro]'), introCopy = booking?.querySelector('[data-ub-copy="pending_payment"]');
  if (intro && introCopy) intro.textContent = introCopy.textContent;
  const submit = booking?.querySelector('button[type="submit"]'), submitCopy = booking?.querySelector('[data-ub-submit="pending_payment"]');
  if (submit && submitCopy) submit.textContent = submitCopy.textContent;
  for (const map of copy.querySelectorAll('.map iframe')) {
    const stub = copy.createElement('div');
    stub.className = 'ce-map';
    stub.textContent = 'Google Maps газрын зураг энд харагдана';
    map.replaceWith(stub);
  }
  copy.body.querySelectorAll('script,iframe,noscript,template').forEach((el) => el.remove());
  const fdoc = frame.contentDocument, win = frame.contentWindow;
  if (!fdoc || !win) return;
  const y = win.scrollY;
  fdoc.documentElement.replaceChild(fdoc.adoptNode(copy.body), fdoc.body);
  win.scrollTo(0, y);
  previewEls = els;
  markActive(false);
}
const schedulePreview = () => { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, 180); };

/** Харагдац дээр идэвхтэй талбарын элементийг тодруулна; scroll — харагдахгүй байвал гүйлгэнэ */
function markActive(scroll) {
  const fdoc = frame.contentDocument, win = frame.contentWindow;
  if (!fdoc || !win) return;
  fdoc.querySelectorAll('[data-ed-on]').forEach((el) => el.removeAttribute('data-ed-on'));
  const el = activeId && previewEls.get(activeId);
  if (!el || !el.isConnected || el.closest('head')) return;
  el.setAttribute('data-ed-on', '');
  if (!scroll) return;
  const box = el.getBoundingClientRect();
  if (!box.width && !box.height) return;   // энэ дэлгэцийн хэмжээнд нуугдсан (жишээ нь утасны цэс)
  if (box.top < 70 || box.bottom > win.innerHeight - 20) win.scrollTo({ top: Math.max(0, win.scrollY + box.top - win.innerHeight * 0.3), behavior: 'smooth' });
}
function setActive(id, scroll = true) {
  activeId = id;
  markActive(scroll);
}

function fitFrame() {
  const width = device === 'phone' ? 390 : 1280;
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  const scale = Math.min(1, w / width);
  frame.style.width = width + 'px';
  frame.style.height = Math.round(h / scale) + 'px';
  frame.style.transform = 'scale(' + scale + ')';
  frame.style.marginLeft = Math.max(0, Math.round((w - width * scale) / 2)) + 'px';
}
if (window.ResizeObserver) new ResizeObserver(fitFrame).observe(stage);
for (const b of $$('[data-device]', previewBox)) {
  b.addEventListener('click', () => {
    device = b.dataset.device;
    $$('[data-device]', previewBox).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    fitFrame();
    markActive(true);
  });
}
const previewToggle = $('#contentPreviewToggle');
function setPreviewCollapsed(collapsed) {
  previewBox.classList.toggle('is-collapsed', collapsed);
  previewToggle.setAttribute('aria-expanded', String(!collapsed));
  previewToggle.textContent = collapsed ? 'Харах' : 'Нуух';
  if (!collapsed) fitFrame();
}
previewToggle.addEventListener('click', () => setPreviewCollapsed(!previewBox.classList.contains('is-collapsed')));
// Утас, жижиг таблет (≤ 860px): харагдац анх хураалттай. Дээд талд наалддаг тул нээлттэй үед дэлгэцийн талыг эзэлж, доорх
// талбар, товчийг (жишээ нь «Бичлэг оруулах») халхалдаг. Хураалттай үед нарийн мөр л үлдэнэ; «Харах»-аар нээнэ.
if (window.matchMedia && matchMedia('(max-width: 860px)').matches) setPreviewCollapsed(true);

/* ---------- Талбарууд ---------- */
function updateState() {
  for (const { field, row, reset } of rows.values()) {
    row.classList.toggle('is-unsaved', fieldDirty(field));
    reset.hidden = valueOf(field, draft) === field.value;
  }
  for (const group of groups.values()) {
    const n = [...rows.values()].filter((r) => r.section === group.el && fieldDirty(r.field)).length + group.lists.filter(listDirty).length;
    group.badge.hidden = !n;
    group.badge.textContent = n + ' өөрчлөлт';
  }
  discardButton.hidden = !dirty() || saving;
  refreshDirty();
}

function fieldRow(field, section) {
  const row = make('div', 'field ce-row');
  const isImage = field.kind === 'src';
  const long = field.kind === 'text' && field.value.length > 60;
  const input = make(long ? 'textarea' : 'input');
  input.id = 'content-' + field.id;
  input.maxLength = MAX_VALUE;
  input.value = valueOf(field, draft);
  input.dataset.fid = field.id;
  if (long) input.rows = 3;
  if (field.kind === 'position') { input.type = 'number'; input.min = '0'; input.max = '99'; input.inputMode = 'numeric'; }
  if (field.kind === 'href' || field.kind === 'map') input.inputMode = 'url';
  const label = make('label', '', field.label);
  label.htmlFor = input.id;
  const reset = button('Анхны утга', () => {
    input.value = field.value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  }, false, 'btn btn--ghost btn--sm ce-row__reset');
  reset.title = 'Сайтын анхны (хөгжүүлэгчийн) утгыг буцааж тавина';
  const head = make('div', 'ce-row__head');
  head.append(label, reset);

  if (isImage) {
    row.classList.add('ce-img');
    const thumb = make('button', 'ce-img__thumb');
    thumb.type = 'button';
    thumb.setAttribute('aria-label', field.label + ' — зураг солих');
    const img = make('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    thumb.append(img, make('span', 'ce-img__hint', 'Зураг солих'));
    const upload = uploadControl(input, null, { label: 'Компьютер / утаснаас зураг оруулах' });
    // Дарахад сайтын зургийн сангаас сонгох цонх (дотор нь «Компьютер / утаснаас оруулах»)
    thumb.addEventListener('click', () => openPhotoPicker({ current: input.value, title: field.label, onPick: (v) => setImageValue(input, v) }));
    const updateThumb = () => {
      const ok = safeValue('src', input.value);
      thumb.classList.toggle('is-empty', !ok);
      if (ok) img.src = new URL(imagePreview(input.value), location.origin + PATH).href;
      else img.removeAttribute('src');
    };
    input.setAttribute('list', 'contentPhotos');
    input.addEventListener('change', updateThumb);
    input.addEventListener('input', updateThumb);
    const manual = make('details', 'ce-extra');
    const inner = make('div', 'ce-extra__body');
    inner.append(input, make('p', 'hint', 'Сайтын сангийн зургийн зам (жишээ нь /assets/img/photos/…) эсвэл https:// зургийн холбоос.'));
    manual.append(make('summary', '', 'Холбоос гараар оруулах'), inner);
    const body = make('div', 'ce-img__body');
    const fromLib = button('Сангаас сонгох', () => openPhotoPicker({ current: input.value, title: field.label, onPick: (v) => setImageValue(input, v) }), false, 'btn btn--primary btn--sm');
    upload.prepend(fromLib);
    body.append(head, upload, make('p', 'hint', 'Зураг дээр дарж сангаас сонгоно. Файлаа энд чирж оруулж болно — зургийг автоматаар шахна.'), manual);
    row.append(thumb, body);
    // Чирж оруулах
    const drag = (on) => (event) => { if ([...(event.dataTransfer?.types || [])].includes('Files')) { event.preventDefault(); row.classList.toggle('is-drop', on); } };
    row.addEventListener('dragover', drag(true));
    row.addEventListener('dragleave', drag(false));
    row.addEventListener('drop', async (event) => {
      const file = event.dataTransfer?.files?.[0];
      if (!file) return;
      event.preventDefault();
      row.classList.remove('is-drop');
      const note = upload.querySelector('[role="status"]');
      note.textContent = 'Зураг бэлдэж байна…';
      try {
        input.value = await queueImage(file);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        note.textContent = 'Зураг бэлэн. Хадгалахад сайтад байршуулна.';
      } catch (error) { note.textContent = error.message || 'Зураг нээх боломжгүй байна.'; }
    });
    updateThumb();
  } else {
    row.append(head, input);
  }
  input.addEventListener('input', () => {
    draft[field.id] = input.value;
    for (const twin of twins.get(field.id) || []) draft[twin.id] = input.value;
    input.removeAttribute('aria-invalid');
    updateState();
  });
  rows.set(field.id, { field, row, input, reset, section });
  return row;
}

function renderList(body, spec) {
  const block = make('div', 'ce-list');
  const isFaq = spec.key === FAQ_KEY;
  const isVideo = spec === videoList;
  const ordered = isFaq || isVideo;   // дарааллыг «Дээш / Доош»-оор (картууд байрлалын тоогоор)
  block.append(make('h3', 'ce-list__title', isFaq ? 'Асуулт, хариултууд' : isVideo ? 'Бичлэгүүд' : 'Нэмэлт ' + spec.name.toLowerCase()));
  if (isVideo) {
    block.prepend(videoPanel);   // хэсгийн хамгийн дээр; нэг л зангилаа: хэсгийг дахин зурахад шинэ блок руу шилжинэ
    block.append(make('p', 'hint', 'YouTube холбоос (youtube.com/watch?v=…, youtu.be/…, Shorts) бас болно. «Дээш / Доош»-оор эрэмбэлнэ; бүгдийг нуувал сайтын «Бичлэг» хэсэг, цэсний холбоос нуугдана.'));
  }
  const editor = make('div');
  editor.id = 'editor-' + spec.key;
  block.append(editor);
  if (isVideo) block.append(make('p', 'hint', 'Анхаар: «Сайтаас нуух» нь нууцлал биш — бичлэг зөвхөн нүүр хуудаснаас далдлагдана, файл нь нээлттэй хэвээр, хаяг нь сайтын эх кодоос харагдана. Нийтэд гаргах зөвшөөрөлгүй бичлэг оруулахгүй байна уу. Бүр мөсөн авах бол «Устгах», дараа нь «Хадгалах» дарна: файл хадгалах сангаас устна.'));
  body.append(block);
  const redraw = (focusIndex) => {
    editor.replaceChildren();
    const items = draft[spec.key] ??= structuredClone(listDefaults[spec.key]);
    items.forEach((item, i) => {
      const row = make('fieldset', 'ce-item');
      row.append(make('legend', '', spec.name + ' ' + (i + 1)));
      const columns = ordered ? spec.fields : [...spec.fields, ['position', 'Харагдах байрлал']];
      for (const [key, label, optional] of columns) {
        const file = isVideo && key === 'url' ? hostedVideo(item.url) || localVideo(item.url) : null;
        if (file) {
          // Оруулсан эсвэл сайтын бичлэг: зам, холбоос бичихгүй — нүүр зураг ба тайлбар л
          const cover = make('div', 'ce-video__cover');
          const thumb = make('img', 'ce-video__thumb is-short');
          thumb.alt = '';
          thumb.loading = 'lazy';
          thumb.src = videoPoster(file);
          const saved = hostedIds(listValue(baseline, videoList));
          cover.append(thumb, make('p', 'hint', !hostedVideo(file) ? 'Сайтын бичлэг' : saved.includes(hostedVideoId(file)) ? 'Оруулсан бичлэг' : 'Шинээр оруулсан бичлэг — «Хадгалах» дарсны дараа сайтад гарна'));
          row.append(cover);
          continue;
        }
        const wrapper = make('label', 'field', label + (optional ? ' (заавал биш)' : ''));
        const input = make(['answer', 'text'].includes(key) ? 'textarea' : 'input');
        input.value = item[key];
        input.maxLength = key === 'question' ? 240 : isVideo ? (key === 'url' ? 200 : 120) : MAX_VALUE;
        if (key === 'image') input.setAttribute('list', 'contentPhotos');
        if (key === 'position') { input.type = 'number'; input.min = '1'; input.max = '99'; }
        let check = null;
        if (isVideo && key === 'url') {
          input.inputMode = 'url';
          input.placeholder = 'https://www.youtube.com/watch?v=…';
          input.setAttribute('list', 'contentVideos');
          const thumb = make('img', 'ce-video__thumb');
          thumb.alt = '';
          thumb.referrerPolicy = 'no-referrer';
          const note = make('p', 'hint');
          check = () => {
            const id = youtubeId(input.value), local = localVideo(input.value) || hostedVideo(input.value);   // сайтын файл эсвэл оруулсан бичлэгийн хаяг
            thumb.hidden = !id && !local;
            thumb.classList.toggle('is-short', !!local);
            if (local) thumb.src = videoPoster(local);
            else if (id) thumb.src = 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg';
            else thumb.removeAttribute('src');
            const bad = !id && !local && !!input.value.trim();
            note.classList.toggle('is-err', bad);
            note.textContent = bad ? 'Бичлэг танигдсангүй. YouTube-ийн «Хуваалцах» холбоосыг тавина уу (эсвэл жагсаалтаас сайтын бичлэг сонгоно).' : '';
          };
          wrapper.append(input, note, thumb);
        }
        input.addEventListener('input', () => {
          item[key] = key === 'position' ? input.valueAsNumber : input.value;
          if (check) check();
          updateState();
        });
        if (check) check(); else wrapper.append(input);
        row.append(wrapper);
        if (key === 'image') {
          const up = uploadControl(input, null, { label: 'Компьютер / утаснаас зураг оруулах' });
          up.prepend(button('Сангаас сонгох', () => openPhotoPicker({ current: input.value, title: spec.name + ' ' + (i + 1) + ' · зураг', onPick: (v) => setImageValue(input, v) }), false, 'btn btn--primary btn--sm'));
          row.append(up);
        }
      }
      const hide = make('label', 'ce-item__hide');
      const checkbox = make('input');
      checkbox.type = 'checkbox';
      checkbox.checked = item.hidden;
      checkbox.addEventListener('change', () => { item.hidden = checkbox.checked; updateState(); schedulePreview(); });
      hide.append(checkbox, ' Сайтаас нуух');
      const actions = make('div', 'actions');
      actions.append(hide);
      if (ordered) {
        const move = (next) => { [items[i], items[next]] = [items[next], items[i]]; redraw(next); };
        actions.append(button('↑ Дээш', () => move(i - 1), i === 0), button('↓ Доош', () => move(i + 1), i + 1 === items.length));
      }
      actions.append(button('Устгах', () => {
        items.splice(i, 1);
        redraw(Math.min(i, items.length - 1));
        if (isVideo) dropUnusedVideos();   // хадгалаагүй оруулсан бичлэг бол файл нь одоо устна; хадгалсан бол «Хадгалах» дарахад
      }));
      row.append(actions);
      editor.append(row);
    });
    const add = button('+ ' + spec.name + ' нэмэх', () => {
      const next = Object.fromEntries(spec.fields.map(([key]) => [key, '']));
      if (!ordered) next.position = items.length + sourceDoc.querySelectorAll(spec.grid + ' > ' + spec.item).length + 1;
      if (spec.key === 'service-cards') next.cta = 'Дэлгэрэнгүй';
      items.push({ ...next, hidden: false });
      redraw(items.length - 1);
    }, items.length >= (isVideo ? MAX_VIDEOS : 30));
    const foot = make('div', 'actions');
    if (!isVideo) foot.append(add);   // бичлэг: дээрх самбарын «Бичлэг оруулах» / «Холбоосоор нэмэх»
    if (ordered) foot.append(button(isFaq ? 'Анхны асуултуудаар дүүргэх' : 'Анхны бичлэгүүдээр дүүргэх', async () => {
      const uploaded = isVideo ? hostedIds(items).length : 0;
      if (uploaded && !await dialog({
        title: 'Оруулсан бичлэгүүд хасагдана',
        body: 'Жагсаалт сайтын анхны бичлэгүүдээр солигдоно. Таны оруулсан ' + uploaded + ' бичлэг жагсаалтаас хасагдаж, «Хадгалах» дарсны дараа файл нь бүр мөсөн устна.',
        confirm: 'Солих', cancel: 'Үлдээх', danger: true,
      })) return;
      draft[spec.key] = structuredClone(listDefaults[spec.key]);
      redraw(0);
      if (isVideo) dropUnusedVideos();
    }, false, 'btn btn--ghost btn--sm'));
    editor.append(foot);
    if (focusIndex !== undefined) (editor.querySelectorAll('fieldset')[focusIndex]?.querySelector('input, textarea') || (isVideo ? videoAdd : add)).focus();
    if (isVideo) paintVideoPanel();
    updateState();
    schedulePreview();
  };
  if (isVideo) videoRedraw = redraw;
  redraw();
}

function render() {
  sections.replaceChildren();
  rows.clear();
  groups.clear();
  // Хэсгүүд хуудсан дээрх дарааллаар; хайлтын мэдээлэл (title, description) хамгийн сүүлд
  const byGroup = new Map();
  twins.clear();
  const marquee = new Map();
  for (const field of fields) {
    if (field.group === 'Технологийн мөр' && field.kind === 'text') {
      const key = field.value + '\0' + valueOf(field, draft);
      const lead = marquee.get(key);
      if (lead && field.el.closest('[aria-hidden="true"]')) { twins.set(lead.id, [...(twins.get(lead.id) || []), field]); continue; }
      if (!lead) marquee.set(key, field);
    }
    if (!byGroup.has(field.group)) byGroup.set(field.group, new Map());
    // Сайтын нэг карт (үйлчилгээ, сэтгэгдэл, алхам, багц …)-ын талбарууд нэг блокт
    const cards = byGroup.get(field.group);
    const key = field.el.closest(SITE_CARD) || field.el;
    if (!cards.has(key)) cards.set(key, []);
    cards.get(key).push(field);
  }
  for (const spec of lists) if (!byGroup.has(spec.group)) byGroup.set(spec.group, new Map());
  const names = [...byGroup.keys()].sort((a, b) => (a === 'Хайлтын мэдээлэл') - (b === 'Хайлтын мэдээлэл'));
  for (const name of names) {
    const section = make('details', 'panel ce-sec');
    const summary = make('summary');
    const badge = make('span', 'badge ce-sec__badge');
    badge.hidden = true;
    summary.append(make('span', 'ce-sec__name', name), badge);
    const body = make('div', 'ce-sec__body');
    section.append(summary, body);
    const groupLists = lists.filter((spec) => spec.group === name);
    const group = { el: section, badge, first: null, lists: groupLists };
    groups.set(name, group);
    if (ELSEWHERE[name]) {
      const [href, text] = ELSEWHERE[name];
      const note = make('a', 'ce-else', text + ' →');
      note.href = href;
      body.append(note);
    }
    // «Видео бичлэг»: бичлэгийн жагсаалт (дээрээ «Бичлэг оруулах» товчтой) хэсгийн гарчгийн талбаруудаас ӨМНӨ — утсан дээр
    // хэсгийг нээмэгц товч харагдана, шинэ мөр товчны яг доор нэмэгдэнэ
    const lead = groupLists.filter((spec) => spec === videoList);
    for (const spec of lead) renderList(body, spec);
    for (const [key, cardFields] of byGroup.get(name)) {
      group.first ??= cardFields[0].id;
      const card = make('div', 'ce-card');
      const title = key.matches?.(SITE_CARD) && key.querySelector('h3,.testi__tag')?.textContent.trim();
      if (title) { card.classList.add('ce-card--box'); card.append(make('h3', 'ce-card__title', title)); }
      const extras = (list, target) => {
        const more = make('details', 'ce-extra');
        const inner = make('div', 'ce-extra__body');
        more.append(make('summary', '', 'Нэмэлт: ' + [...new Set(list.map((f) => EXTRA_NAME[f.kind] || 'тохиргоо'))].join(', ')), inner);
        for (const field of list) inner.append(fieldRow(field, section));
        if (list.some((f) => valueOf(f, draft) !== f.value)) more.open = true;
        target.append(more);
      };
      // Элемент бүрээр: үндсэн талбар (бичвэр, зураг) ил, түүний холбоос / зургийн тайлбар «Нэмэлт»-д
      const byEl = new Map();
      for (const field of cardFields) byEl.set(field.el, [...(byEl.get(field.el) || []), field]);
      const loose = [];
      for (const list of byEl.values()) {
        const primary = list.filter((f) => PRIMARY.has(f.kind));
        const extra = list.filter((f) => !PRIMARY.has(f.kind));
        if (!primary.length) { loose.push(...extra); continue; }
        const block = make('div', 'ce-el');
        for (const field of primary) block.append(fieldRow(field, section));
        if (extra.length) extras(extra, block);
        card.append(block);
      }
      if (loose.length && title) extras(loose, card);
      else for (const field of loose) card.append(fieldRow(field, section));
      body.append(card);
    }
    for (const spec of groupLists) if (!lead.includes(spec)) renderList(body, spec);
    // Нэг удаад нэг хэсэг нээлттэй (хайлтын үед бүх тохирсон хэсэг нээгдэнэ)
    section.addEventListener('toggle', () => {
      if (!section.open) return;
      if (!search.value.trim()) for (const other of groups.values()) if (other.el !== section) other.el.open = false;
      if (group.first && !focusing && !section.contains(document.activeElement?.closest('.ce-row') || null)) setActive(group.first);
    });
    sections.append(section);
  }
  applySearch();
  updateState();
}

/** Талбарыг нээж фокуслана (харагдац дээр дарсан, эсвэл хадгалахад алдаа гарсан үед) */
function focusField(id, { fromPreview = false } = {}) {
  const entry = rows.get(id);
  if (!entry) return;
  if (entry.row.hidden || entry.section.hidden) { search.value = ''; applySearch(); }
  focusing = true;
  openAll(entry.input);
  activeId = id;
  markActive(!fromPreview);
  const target = entry.field.kind === 'src' ? entry.row.querySelector('.ce-img__thumb') : entry.input;
  // toggle үйл явдал (бусад хэсгийг хаах) дууссаны дараа гүйлгэнэ
  setTimeout(() => {
    target.focus({ preventScroll: true });
    entry.row.scrollIntoView({ block: 'center', behavior: 'instant' });
    entry.row.classList.add('is-flash');
    setTimeout(() => entry.row.classList.remove('is-flash'), 1200);
    focusing = false;
  }, 60);
}
sections.addEventListener('focusin', (event) => {
  const row = event.target.closest('.ce-row');
  const id = row && (row.querySelector('[data-fid]')?.dataset.fid);
  if (id && id !== activeId) setActive(id);
});
form.addEventListener('input', (event) => { if (event.target !== search) schedulePreview(); });

/* ---------- Хайлт ---------- */
let searching = false;
function applySearch() {
  const q = search.value.trim().toLowerCase();
  if (searching && !q) for (const group of groups.values()) group.el.open = false;   // хайлт цэвэрлэхэд хэсгүүд эвхэгдэнэ
  searching = !!q;
  let hits = 0;
  for (const { field, row, input } of rows.values()) {
    const match = !q || (field.label + ' ' + input.value).toLowerCase().includes(q);
    row.hidden = !match;
    if (match) hits++;
  }
  for (const card of $$('.ce-card, .ce-extra', sections)) {
    const inner = $$('.ce-row', card);
    if (inner.length) card.hidden = inner.every((r) => r.hidden);
    if (q && card.matches('.ce-extra') && !card.hidden) card.open = true;
  }
  for (const [name, group] of groups) {
    const nameHit = q && name.toLowerCase().includes(q);
    const any = $$('.ce-row', group.el).some((r) => !r.hidden);
    $$('.ce-list, .ce-else', group.el).forEach((el) => { el.hidden = !!q && !nameHit; });
    group.el.hidden = !!q && !any && !nameHit;
    if (q && !group.el.hidden) group.el.open = true;
  }
  searchNote.textContent = !q ? '' : hits ? hits + ' талбар олдлоо.' : 'Олдсонгүй. Сайт дээр харагдаж буй үгээр хайж үзнэ үү.';
}
search.addEventListener('input', applySearch);
search.addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });

/* ---------- Ачаалах / хадгалах ---------- */
export function mount() {
  if (ready) { fitFrame(); return; }
  load();
}

export async function load() {
  if (!session.user || ready || loading) return;
  const id = ++generation;
  loading = true;
  retry.hidden = true;
  sections.replaceChildren();
  message('Ачаалж байна…');
  lock();
  try {
    const [response, snapshot] = await Promise.all([fetch(PATH, { cache: 'no-cache' }), getDocFromServer(ref)]);
    if (!response.ok) throw new Error('Хуудсыг ачаалж чадсангүй.');
    const source = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (id !== generation) return;
    restoreContent(source);
    sourceDoc = source;
    fields = contentFields(source, PATH);
    original = { raw: snapshot.data()?.values ?? null };
    if (original.raw !== null) {
      const stored = JSON.parse(original.raw);
      if (!stored || typeof stored !== 'object' || Array.isArray(stored) || original.raw.length > MAX_PAYLOAD) throw new Error('content-format');
    }
    baseline = parseContent(original.raw);
    lists = [faqList, videoList, ...cardLists];
    listDefaults = Object.fromEntries(lists.map((spec) => [spec.key, spec === faqList ? faqItems(source) : spec === videoList ? videoItems(source) : []]));
    for (const spec of lists) {
      const stored = baseline[spec.key];
      // Хадгалсан `video-items`-д хуучин төрлүүд л байна (оруулсан бичлэг тусдаа `video-extra`-д) → хуучин шалгуураар
      if (stored !== undefined && !(spec === videoList ? validVideos : validOf(spec))(stored)) throw new Error('content-format');
    }
    baseline = videosToMemory(baseline, listDefaults[VIDEO_KEY]);   // оруулсан бичлэгүүдийг жагсаалтад байранд нь нэгтгэнэ
    draft = structuredClone(baseline);
    ready = true;
    render();
    fitFrame();
    renderPreview();
    loadVideoService();
    message('');
  } catch (error) {
    if (id !== generation) return;
    message(error.code ? errText(error) : 'Хуудсыг ачаалж чадсангүй.');
    retry.hidden = false;
  } finally {
    if (id === generation) {
      loading = false;
      lock();
      refreshDirty();
    }
  }
}

async function save() {
  if (!dirty() || saving || !session.user) return;
  // Илгээж буй бичлэгийн мөр хараахан жагсаалтад ороогүй: одоо хадгалбал тэр файл «жагсаалтад байхгүй» болж устах байсан
  if (videoRun) { message(VIDEO_WAIT); return; }
  const id = generation;
  const changes = fields.filter(fieldDirty);
  const invalid = changes.find((field) => !safeValue(field.kind, valueOf(field, draft)));
  if (invalid) {
    focusField(invalid.id);
    rows.get(invalid.id).input.setAttribute('aria-invalid', 'true');
    message('Утгыг шалгана уу. Зураг болон холбоос зөвшөөрсөн хаягтай байх ёстой.');
    return;
  }
  const values = { ...baseline };
  for (const field of fields) {
    const value = valueOf(field, draft);
    if (value === field.value) delete values[field.id];
    else values[field.id] = value;
  }
  for (const spec of lists) {
    const items = listValue(draft, spec);
    const valid = validOf(spec);
    if (!valid(items)) {
      const editor = document.getElementById('editor-' + spec.key);
      search.value = '';
      applySearch();
      openAll(editor);
      const bad = items.findIndex((item) => !valid([item]));
      const row = editor.querySelectorAll('fieldset')[bad < 0 ? items.length - 1 : bad];
      setTimeout(() => { row?.scrollIntoView({ block: 'center' }); row?.querySelector('input, textarea')?.focus(); }, 30);
      message(spec !== videoList ? spec.name + ' · Бичвэр, холбоос болон байрлалыг шалгана уу.'
        : bad < 0 ? 'Бичлэг ' + MAX_VIDEOS + '-оос ихгүй байх ёстой. Илүү мөрийг устгана уу.'
          : 'Бичлэг · YouTube-ийн холбоосыг шалгана уу (хоосон мөр байвал устгана уу).');
      return;
    }
    if (same(items, listDefaults[spec.key])) delete values[spec.key];
    else values[spec.key] = structuredClone(items);
  }
  // values = ажлын хэлбэр (бүтэн жагсаалт). Хадгалах хэлбэрт оруулсан бичлэгүүд тусдаа түлхүүрт очно (site-content.js).
  const raw = JSON.stringify(videosToStored(values, listDefaults[VIDEO_KEY]));
  if (new TextEncoder().encode(raw).length > MAX_PAYLOAD) {
    message('Энэ хуудасны өөрчлөлт хадгалах хэмжээнээс хэтэрсэн байна.');
    return;
  }
  const images = queuedImages([
    ...fields.filter((field) => field.kind === 'src').map((field) => values[field.id]),
    ...cardLists.flatMap((spec) => (values[spec.key] || []).map((item) => item.image)),
  ]);
  if (images.length > 12) { message('Нэг хадгалалтаар 12 хүртэлх зураг нэмнэ үү.'); return; }
  saving = true;
  lock();
  message('Хадгалж байна…');
  try {
    const claims = changes.filter((field) => field.kind === 'text' || field.kind === 'content')
      .flatMap((field) => findClaims(valueOf(field, draft)).map((claim) => claim.label));
    for (const spec of lists) {
      const prior = listValue(baseline, spec);
      for (const row of listValue(draft, spec)) {
        if (prior.some((old) => same(old, row))) continue;
        const text = spec.fields.map(([key]) => row[key]).join(' ');
        claims.push(...findClaims(text).map((claim) => claim.label));
      }
    }
    if (claims.length && !await dialog({
      title: 'Нийтлэх бичвэрээ шалгана уу',
      body: 'Анхаарах хэллэгүүд · ' + [...new Set(claims)].join(', '),
      confirm: 'Хадгалах', cancel: 'Буцаж засах', safe: true,
    })) { message(''); return; }
    if (id !== generation || !session.user) return;
    // Шинээр нэмэгдсэн оруулсан бичлэг бүрийн файл хадгалах санд байгааг хадгалахын ӨМНӨ шалгана — байхгүй файлтай карт сайтад гарахгүй
    // Хаягаар нь харьцуулна (дугаараар биш): хадгалсан бичлэгийн дугаартай ч өөр сангийн хаяг гараар нэмэгдсэн бол мөн шалгагдана
    const videosBefore = hostedIds(listValue(baseline, videoList));
    const videosAfter = hostedIds(listValue(values, videoList));
    const urlsBefore = new Set(listValue(baseline, videoList).map((item) => item.url));
    const urlsAdded = listValue(values, videoList).map((item) => item.url).filter((url) => hostedVideoId(url) && !urlsBefore.has(url));
    if (urlsAdded.length) {
      let files;
      try { files = await verifyVideos([...new Set(urlsAdded.map(hostedVideoId))]); } catch (error) {
        if (id === generation) message('Оруулсан бичлэгийг шалгаж чадсангүй. ' + videoErrorText(error && error.code));
        return;
      }
      if (id !== generation || !session.user) return;
      // Файл нь санд байх ёстой, хаяг нь манай сангийн өгсөн хаягтай ЯГ ижил байх ёстой
      const bad = urlsAdded.find((url) => { const file = files[hostedVideoId(url)]; return !file || file.url !== url; });
      if (bad) {
        const editor = document.getElementById('editor-' + VIDEO_KEY);
        const row = editor.querySelectorAll('fieldset')[listValue(draft, videoList).findIndex((item) => item.url === bad)];
        search.value = '';
        applySearch();
        openAll(editor);
        setTimeout(() => row?.scrollIntoView({ block: 'center' }), 30);
        message(files[hostedVideoId(bad)] ? 'Энэ бичлэгийн хаяг манай хадгалах сангийнх биш байна. Тэр мөрийг устгана уу.'
          : 'Оруулсан бичлэгийн файл хадгалах санд алга байна. Тэр мөрийг устгаад бичлэгээ дахин оруулна уу.');
        return;
      }
    }
    const old = original.raw;
    await runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      if ((current.data()?.values ?? null) !== old) throw new Error('content-conflict');
      writeImages(tx, images);
      tx.set(ref, { values: raw, updatedAt: serverTimestamp() });
    });
    clearImageUploads(images);
    if (id !== generation) return;
    original.raw = raw;
    baseline = values;   // ажлын хэлбэр (= videosToMemory(хадгалсан))
    const saved = 'Хадгалагдлаа. Сайтыг дахин ачаалахад зочдод шинэ хувилбар харагдана.';
    message(saved);
    snack('Нүүр хуудас хадгалагдлаа');
    // Жагсаалтаас хасагдсан оруулсан бичлэгийн файлыг одоо устгана. Сервер сайтын ШИНЭ хадгалсан жагсаалтыг өөрөө уншиж,
    // түүнд байхгүйг л устгадаг тул буруу файл устах боломжгүй. Бүтэлгүйтвэл анхааруулна (ажил хадгалагдсан хэвээр).
    for (const one of videosAfter) { freshVideos.delete(one); staleVideos.delete(one); }   // хадгалсан жагсаалтад байгаа файл «арилгах ёстой» биш
    const gone = [...videosBefore, ...freshVideos, ...staleVideos].filter((one) => !videosAfter.includes(one));
    if (gone.length) {
      removeVideoFiles(gone).then((result) => {
        if (id !== generation || status.textContent !== saved) return;
        message(result.done ? saved + ' ' + deleteText(result.gone, result.used)
          : saved + ' Гэхдээ хассан бичлэгийн файлыг хадгалах сангаас арилгаж чадсангүй — «Видео бичлэг» хэсгийн «Дахин оролдох»-ыг дарна уу.');
      });
    }
    paintVideoPanel();   // анхааруулгын мөр staleVideos-ийн шинэ төлөвийг дагана
    clearVideoDone();
    redrawVideos();   // «Шинээр оруулсан» тэмдэглэгээ «Оруулсан бичлэг» болно
  } catch (error) {
    if (id === generation) message(error.message === 'content-conflict'
      ? 'Өөр хэрэглэгч хадгалсан байна. Хуудсаа дахин ачаалахын өмнө засвараа хуулж авна уу.'
      : errText(error));
  } finally {
    if (id === generation) {
      saving = false;
      lock();
      updateState();
    }
  }
}

function discard() {
  if (saving) return;
  stopVideo();   // явж буй оруулалтыг зогсооно
  const open = [...groups].find(([, group]) => group.el.open)?.[0];
  draft = structuredClone(baseline);
  render();
  if (open && groups.has(open)) groups.get(open).el.open = true;
  renderPreview();
  message('');
  lock();
  dropUnusedVideos();   // хадгалаагүй оруулсан бичлэгийн файл хэрэггүй болсон — одоо устгана
}
discardButton.addEventListener('click', async () => {
  if (await dialog({ title: 'Өөрчлөлтийг болих уу?', body: 'Хадгалаагүй бүх засвар хамгийн сүүлд хадгалсан хувилбар руу буцна.', confirm: 'Болих', cancel: 'Үргэлжлүүлж засах', danger: true })) discard();
});
retry.addEventListener('click', load);
form.addEventListener('submit', (event) => { event.preventDefault(); save(); });
registerForm('content', {
  isDirty: dirty, save, anchor: $('#contentActions'),
  busy: () => saving ? 'Сайтын мэдээлэл хадгалж байна.' : videoRun ? 'Бичлэг оруулж байна.' : '',
  discard,
  // Гарахын өмнө (нэвтрэлт хүчинтэй хэвээр) — ЗӨВХӨН оруулалт явж байх үед дуудагдана (ui.js leaveBusy: busy() хоосон биш маягт):
  // ажлыг зогсоож, хадгалаагүй файлуудыг арилгана. Оруулалт дууссан боловч хадгалаагүй файлтай гарах, хуудсаа хаах үед
  // дуудагдахгүй — тэр файлыг шөнийн цэвэрлэгээ авна (video-sweep.js: 48 цагаас хойш).
  async leave() {
    if (saving) return;   // хадгалалт явж байхад юу ч устгахгүй: яг хадгалагдаж буй жагсаалтад орсон файл байж болно
    const kept = new Set(hostedIds(listValue(baseline, videoList)));
    const unsaved = [...freshVideos, ...staleVideos].filter((one) => !kept.has(one));
    stopVideo();
    if (unsaved.length) await deleteVideos(unsaved).catch(() => {});
  },
  reset() {
    stopVideo();   // энд нэвтрэлт аль хэдийн дууссан: серверт хандахгүй
    freshVideos.clear();
    staleVideos.clear();
    deletingVideos.clear();
    videoService = null;
    videoRedraw = null;
    clearImageUploads();
    clearTimeout(previewTimer);
    generation++;
    ready = loading = saving = false;
    sourceDoc = null;
    original = null;
    draft = baseline = {};
    fields = [];
    lists = [];
    rows.clear();
    groups.clear();
    previewEls = new Map();
    activeId = null;
    frameReady = null;
    frame.removeAttribute('srcdoc');
    sections.replaceChildren();
    search.value = '';
    searchNote.textContent = '';
    message('');
    lock();
  },
});
lock();
