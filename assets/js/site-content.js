/* Public content fields shared by the editor and the site. Text is never parsed as HTML. */
export const MAX_VALUE = 2000;
export const MAX_PAYLOAD = 80000;
const groups = {
  header: 'Дээд цэс', footer: 'Доод хэсэг', hero: 'Эхний дэлгэц',
  services: 'Үйлчилгээ', promo: 'Урамшуулал', treatments: 'Онцлох эмчилгээ',
  about: 'Бидний тухай', videos: 'Видео бичлэг', process: 'Үйлчлүүлэх дараалал', reviews: 'Сэтгэгдэл',
  faq: 'Түгээмэл асуулт', blog: 'Зөвлөгөө', contact: 'Холбоо барих', cta: 'Цаг захиалах уриалга', other: 'Бусад мэдээлэл',
};
const attrs = { map: 'Google Maps холбоос', position: 'Дараалал (0 бол нуух)', title: 'Тайлбар', src: 'Зураг', alt: 'Зургийн тайлбар', href: 'Холбоос', placeholder: 'Талбарын жишээ', content: 'Хайлтын мэдээлэл' };
const shared = 'header.header,footer.footer,.drawer,.mobile-bar';
const textLabels = { H1: 'Үндсэн гарчиг', H2: 'Гарчиг', H3: 'Дэд гарчиг', P: 'Тайлбар', A: 'Холбоосын нэр', BUTTON: 'Товчны нэр', TITLE: 'Хуудасны гарчиг' };
const skip = 'script,style,svg,noscript,template,[data-home],#treatList,#treatChips,#priceList,#hubList .toc,#hubList h2,#hubList .list,[data-site],[data-count],#faq .faq__item,[data-videos],#ub-done,#ub-alert,#ub-service,#ub-slots,.form__ok,.sr-only,[data-pack-count],[data-pack] h3,.pack__price strong';
const htmlSpace = /[\t\n\r ]+/g;
const clean = (s) => s.replace(htmlSpace, ' ').trim();
function hash(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}
export function safeValue(kind, value) {
  if (typeof value !== 'string' || value.length > MAX_VALUE) return false;
  if (kind === 'position') return /^(?:0|[1-9]\d?)$/.test(value);
  if (kind === 'map') {
    try {
      const url = new URL(value);
      return ['https://maps.google.com', 'https://www.google.com'].includes(url.origin) &&
        !url.username && !url.password && (url.pathname === '/maps/embed' ||
          (url.pathname === '/maps' && url.searchParams.get('output') === 'embed'));
    } catch { return false; }
  }
  if (kind !== 'src' && kind !== 'href') return true;
  if (!value || /[\s\\<>"']/u.test(value) || value.startsWith('//')) return false;
  if (kind === 'src' && /^\/?assets\/img\/[\w./-]+(?:\?v=[a-f\d]+)?$/i.test(value)) {
    return !value.split('/').includes('..');
  }
  if (kind === 'href' && /^(?:#|\/(?!\/)|mailto:|tel:)/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function contentFields(doc, path, { includeCommon = false } = {}) {
  const fields = [];
  const occurrences = new Map();
  const positions = new Map();
  const add = (el, kind, raw, apply, node = null) => {
    const common = Boolean(el.closest(shared));
    if (common && path !== '/' && !includeCommon) return;
    if (!common && /^\/emchilgee\/[^/]+/.test(path)) return;
    const value = common && kind === 'href' ? clean(raw).replace(/^\/#/, '#') : clean(raw);
    if (!value && kind !== 'alt') return;
    const region = el.closest(shared + ',section[id],.hero,.section--tight');
    const group = el.closest('head') ? 'Хайлтын мэдээлэл' :
      groups[region?.id] || groups[region?.tagName.toLowerCase()] ||
      (common ? groups.header : region?.classList.contains('hero') ? groups.hero : region?.classList.contains('section--tight') ? groups.cta : groups.other);
    const card = el.closest('.svc,.about__media,.testi,.step,.pack,.feat');
    const special = el.matches('.svc--featured img') ? 'Эмчийн үзлэг, оношлогооны зураг' :
      el.matches('.about__img-sub img') ? 'Бидний тухай · Жижиг зураг' :
      el.matches('.about__img-main img') ? 'Бидний тухай · Үндсэн зураг' : null;
    const context = special || card?.querySelector('h3,.testi__tag')?.textContent.trim();
    const label = [context, el.dataset.contentLabel || attrs[kind] || textLabels[el.tagName] || 'Бичвэр'].filter(Boolean).join(' · ');
    // Keep photo overrides when a developer replaces the underlying static photo file.
    const signature = special ? special : value;
    // Hub (/emchilgee): ангиллын хэсэг deploy бүрт каталогоос хамаарч гарч, алга болдог. Хэсгийн id-г гарын үсэгт оруулснаар
    // ижил бичвэртэй талбарын дугаар (nth) бусад хэсгээс хамаарахгүй — bake (статик DOM), admin, сайт (bake хийсэн DOM) ижил ID олно.
    const scope = el.closest('#hubList > section[id]')?.id;
    const sig = hash([group, kind, el.tagName, signature, ...(scope ? [scope] : [])].join('\0'));
    const occurrenceKey = (common ? 'common' : 'page') + sig;
    const nth = occurrences.get(occurrenceKey) || 0;
    occurrences.set(occurrenceKey, nth + 1);
    fields.push({
      id: sig + '-' + nth,
      group: path === '/' && el.closest('.marquee') ? 'Технологийн мөр' :
        path === '/' && el.closest('.booking') ? 'Захиалгын маягт' :
        path === '/' && el.closest('#treatments') && el.closest('.scroller-wrap') === null && el.closest('.container')?.querySelector('#treatList') ? 'Үйлчилгээний жагсаалт' : group,
      label, kind, value, common, el,
      remember() {
        const entries = JSON.parse(el.getAttribute('data-content-original') || '[]');
        if (node) entries.push({ index: [...el.childNodes].indexOf(node), text: node.data });
        else if (kind !== 'position') {
          const attr = el.tagName === 'META' ? 'content' : kind === 'map' ? 'src' : kind;
          entries.push({ attr, value: el.getAttribute(attr) });
          if (kind === 'src' && el.hasAttribute('srcset')) entries.push({ attr: 'srcset', value: el.getAttribute('srcset') });
        }
        if (entries.length) el.setAttribute('data-content-original', JSON.stringify(entries));
      },
      apply(next) { apply(common && path !== '/' && kind === 'href' && next.startsWith('#') ? '/' + next : next); },
    });
  };
  const selectors = [...shared.split(','), 'title', 'meta[name="description"],meta[property="og:title"],meta[property="og:description"],meta[property="og:image"]'];
  // Эмчээр баталгаажсан хуудсын үндсэн агуулгыг нийтлэх урсгалаар нь засна.
  if (!path.startsWith('/emchilgee/') || path === '/emchilgee/') selectors.push('main');
  for (const el of doc.querySelectorAll(selectors.map(s => s + ', ' + s + ' *').join(', '))) {
    if (el.closest(skip)) continue;
    if (el.matches('img[src]')) {
      add(el, 'src', el.getAttribute('src'), (value) => {
        el.removeAttribute('srcset');
        el.setAttribute('src', value);
      });
      add(el, 'alt', el.getAttribute('alt') || '', (value) => el.setAttribute('alt', value));
    }
    if (el.matches('.map iframe[src]')) {
      add(el, 'map', el.getAttribute('src'), (value) => el.setAttribute('src', value));
      add(el, 'title', el.getAttribute('title') || '', (value) => el.setAttribute('title', value));
    }
    if (el.matches('.bento > .svc,.testi-grid > .testi,.steps > .step,.feats > .feat')) {
      if (!positions.has(el.parentElement)) positions.set(el.parentElement, []);
      const siblings = positions.get(el.parentElement);
      const item = { el, position: siblings.length + 1 };
      siblings.push(item);
      add(el, 'position', String(item.position), (value) => { item.position = Number(value); });
    }
    if (el.matches('a[href]')) add(el, 'href', el.getAttribute('href'), (value) => el.setAttribute('href', value));
    if (el.hasAttribute('placeholder')) add(el, 'placeholder', el.getAttribute('placeholder'), (value) => el.setAttribute('placeholder', value));
    if (el.matches('meta[content]')) add(el, el.matches('[property="og:image"]') ? 'src' : 'content', el.getAttribute('content'), (value) => el.setAttribute('content', value));
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !clean(node.data)) continue;
      const prefix = node.data.match(/^\s*/)[0];
      const suffix = node.data.match(/\s*$/)[0];
      add(el, 'text', node.data, (value) => { node.data = prefix + value + suffix; }, node);
    }
  }
  return Object.assign(fields, { positions });
}

export function parseContent(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_PAYLOAD) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

export function applyContent(fields, overrides, remember = false) {
  for (const field of fields) {
    if (!Object.hasOwn(overrides, field.id)) continue;
    const value = overrides[field.id];
    if (value !== field.value && safeValue(field.kind, value)) {
      if (remember) field.remember();
      field.apply(value);
    }
  }
  for (const [parent, items] of fields.positions || []) {
    if (!items.some((item, i) => item.position !== i + 1)) continue;
    if (remember) [...parent.children].forEach((el, index) => el.dataset.contentOrder = String(index));
    const ordered = [...items].sort((a, b) => a.position - b.position);
    const tail = [...parent.children].find(node => !items.some(item => item.el === node));
    for (const { el, position } of ordered) {
      el.hidden = position === 0;
      parent.insertBefore(el, tail || null);
    }
  }
}

export function pageKey(path) {
  if (path === '/404.html') return '404';
  const cleanPath = path.replace(/\/(?:index\.html)?$/, '');
  return cleanPath ? cleanPath.slice(1).replaceAll('/', '~') : 'home';
}

export const FAQ_KEY = 'faq-items';

export function faqItems(doc) {
  return [...doc.querySelectorAll('#faq .faq__item')].map((item) => ({
    question: clean([...item.querySelector('.faq__q').childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' ')),
    answer: clean(item.querySelector('.faq__a').textContent),
    hidden: false,
  }));
}

export function validFaq(items) {
  return Array.isArray(items) && items.length <= 30 && items.every((item) =>
    item && typeof item.question === 'string' && item.question.trim().length > 0 && item.question.length <= 240 &&
    typeof item.answer === 'string' && item.answer.trim().length > 0 && item.answer.length <= MAX_VALUE &&
    typeof item.hidden === 'boolean');
}

export function applyFaq(doc, items) {
  if (!validFaq(items)) return;
  const list = doc.querySelector('#faq .faq');
  const template = list?.querySelector('.faq__item');
  if (!list) return;
  const visible = items.filter((item) => !item.hidden);
  list.replaceChildren(...visible.map((item, i) => {
    const row = template ? template.cloneNode(true) : doc.createElement('div');
    if (!template) {
      row.className = 'faq__item';
      row.innerHTML = '<button type="button" class="faq__q"><span class="plus" aria-hidden="true">+</span></button><div class="faq__a"><div><p></p></div></div>';
    }
    const button = row.querySelector('.faq__q');
    const answer = row.querySelector('.faq__a p');
    for (const node of [...button.childNodes]) if (node.nodeType === 3) node.remove();
    button.prepend(doc.createTextNode(item.question));
    answer.textContent = item.answer;
    row.classList.toggle('is-open', i === 0);
    button.setAttribute('aria-expanded', String(i === 0));
    return row;
  }));
}

export const VIDEO_KEY = 'video-items';
/** Админаас оруулсан (хадгалах сан дахь) бичлэгүүд — ТУСДАА түлхүүрт: [{ url, title, hidden, at }], at = бүтэн жагсаалт
 *  дахь байр. `video-items`-д хуучин кодын таньдаг мөр л үлдэнэ → кодыг буцаасан ч «Видео бичлэг» хэсэг хоосрохгүй
 *  (оруулсан бичлэг л түр харагдахгүй). Энэ кодын танихгүй мөрийг алгасна, устгахгүй (videosToStored буцааж бичнэ). */
export const VIDEO_EXTRA_KEY = 'video-extra';

/** YouTube холбоосоос бичлэгийн ID (watch?v=, youtu.be/, shorts/, embed/, live/) — танихгүй бол null */
export function youtubeId(value) {
  if (typeof value !== 'string' || value.length > 200) return null;
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.replace(/^(?:www|m|music)\./, '');
  const id = host === 'youtu.be' ? url.pathname.slice(1).split('/')[0] :
    host === 'youtube.com' || host === 'youtube-nocookie.com' ?
      (url.pathname === '/watch' ? url.searchParams.get('v') : (url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/) || [])[1]) : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Сайт дээрх бичлэг (assets/video/<нэр>.mp4) — замыг буцаана, үгүй бол null. Нүүр зураг нь ижил нэртэй .jpg */
const LOCAL_VIDEO = /^\/assets\/video\/[a-z0-9][a-z0-9-]{0,60}\.mp4(?:\?v=[a-f\d]+)?$/;
export const localVideo = (value) => (typeof value === 'string' && LOCAL_VIDEO.test(value.trim()) ? value.trim() : null);
/** Админаас оруулсан бичлэг: Vercel Blob-ын нийтийн сан, серверийн өгсөн нэр (video/<32 hex>.mp4). Query, порт, өөр зам — үгүй.
 *  Хост нь манай ЦОРЫН ГАНЦ сан (skinaid-video, 2026-12-12 үүссэн) — өөр сангийн хаягийг хүлээж авахгүй. Сан солигдвол
 *  гурван хуулбарыг (энд, main.js, api/_lib/video-store.js) хамт солино; сервер шинэ сангийн хаягийг `store_url`-аар тодорхой татгалзана. */
const HOSTED_VIDEO = /^https:\/\/5zpkqq2ikwuk26te\.public\.blob\.vercel-storage\.com\/video\/[0-9a-f]{32}\.mp4$/;
export const hostedVideo = (value) => (typeof value === 'string' && HOSTED_VIDEO.test(value) ? value : null);
/** Оруулсан бичлэгийн дугаар (сан дахь нэрийн 32 тэмдэгт) — устгах, шалгахад */
export const hostedVideoId = (value) => (hostedVideo(value) ? value.slice(-36, -4) : null);
/** Газар дээрээ тоглох эхийн хэв — main.js-ийн тоглуулагч, api/_lib/video-store.js яг ийм хуулбартай (тест тулгана) */
export const VIDEO_SRC_PATTERNS = [LOCAL_VIDEO, HOSTED_VIDEO];
export const videoPoster = (src) => src.replace(/\.mp4(?:\?.*)?$/, '.jpg');

/** «Видео бичлэг» хэсгийн дээд тоо (сайт, admin, build) */
export const MAX_VIDEOS = 20;

const videoMeta = (item) => item && typeof item.title === 'string' && item.title.length <= 120 && typeof item.hidden === 'boolean';

/** ХАДГАЛСАН `video-items` (хуучин кодтой ижил шалгуур): сайтын бичлэг эсвэл YouTube л */
export function validVideos(items) {
  return Array.isArray(items) && items.length <= MAX_VIDEOS && items.every((item) =>
    item && (youtubeId(item.url) !== null || localVideo(item.url) !== null) &&
    typeof item.title === 'string' && item.title.length <= 120 && typeof item.hidden === 'boolean');
}

/** БҮТЭН жагсаалт (зурах, засварлагч): дээр нь оруулсан бичлэг орно */
export function validVideoList(items) {
  return Array.isArray(items) && items.length <= MAX_VIDEOS && items.every((item) =>
    videoMeta(item) && (youtubeId(item.url) !== null || localVideo(item.url) !== null || hostedVideo(item.url) !== null));
}

const knownExtra = (item) => videoMeta(item) && hostedVideo(item.url) !== null && Number.isSafeInteger(item.at) && item.at >= 0;
const knownExtras = (values) => (Array.isArray(values[VIDEO_EXTRA_KEY]) ? values[VIDEO_EXTRA_KEY].filter(knownExtra).sort((a, b) => a.at - b.at) : []);

/** Бүтэн жагсаалт = суурь (`video-items`, байхгүй бол staticBase) + оруулсан бичлэгүүд байрандаа.
 *  null — хадгалсан жагсаалт алга (статик хэвээр) эсвэл суурь мэдэгдэхгүй; [] — суурь хүчингүй (өмнөх шиг: хэсэг нуугдана).
 *  MAX_VIDEOS-оос урт байж болно (хуучин кодоор нэмсэн бол) — зурахдаа эхний 20-ийг авна, засварлагч цөөлөхийг хүснэ. */
export function videoList(values, staticBase) {
  const hasBase = Object.hasOwn(values, VIDEO_KEY);
  const extras = knownExtras(values);
  if (!hasBase && !extras.length) return null;
  const base = hasBase ? values[VIDEO_KEY] : staticBase;
  if (!validVideos(base)) return hasBase ? [] : null;
  const list = base.map((item) => ({ ...item }));
  for (const { at, ...item } of extras) list.splice(Math.min(at, list.length), 0, item);
  return list;
}

/** Хадгалсан хэлбэр → ажлын хэлбэр (admin): `video-items`-д БҮТЭН жагсаалт (оруулсан бичлэг байрандаа), `video-extra`-д
 *  зөвхөн энэ кодын танихгүй үлдэгдэл (хөндөхгүй). Жагсаалтыг бүтээж чадахгүй бол (суурь хүчингүй) юуг ч өөрчлөхгүй —
 *  тэр үед оруулсан бичлэгүүд `video-extra`-даа үлдэж, хадгалахад хэвээр бичигдэнэ (алдагдахгүй). */
export function videosToMemory(values, staticBase) {
  const raw = values[VIDEO_EXTRA_KEY];
  if (!Array.isArray(raw) || !raw.some(knownExtra)) return values;
  const list = videoList(values, staticBase);
  if (!list || !list.length) return values;
  const out = { ...values, [VIDEO_KEY]: list };
  const unknown = raw.filter((item) => !knownExtra(item));
  if (unknown.length) out[VIDEO_EXTRA_KEY] = unknown;
  else delete out[VIDEO_EXTRA_KEY];
  return out;
}

/** Ажлын хэлбэр → хадгалах хэлбэр (videosToMemory-ийн урвуу): `video-items` = хуучин кодын таних мөрүүд (анхдагчтай
 *  ижил бол түлхүүргүй — «анхдагч» хэвээр), `video-extra` = оруулсан бичлэгүүд байрын дугаартай + танихгүй үлдэгдэл. */
export function videosToStored(values, staticBase) {
  if (!Array.isArray(values[VIDEO_KEY])) return values;
  const base = [];
  const extras = [];
  values[VIDEO_KEY].forEach((item, at) => {
    if (hostedVideo(item?.url) !== null) extras.push({ ...item, at });
    else base.push(item);
  });
  const rest = values[VIDEO_EXTRA_KEY];
  if (!extras.length && !Array.isArray(rest)) return values;   // оруулсан бичлэггүй: өмнөх хэлбэр яг хэвээр
  const out = { ...values };
  if (JSON.stringify(base) === JSON.stringify(staticBase)) delete out[VIDEO_KEY];
  else out[VIDEO_KEY] = base;
  const kept = [...extras, ...(Array.isArray(rest) ? rest : [])];
  if (kept.length) out[VIDEO_EXTRA_KEY] = kept;
  else delete out[VIDEO_EXTRA_KEY];
  return out;
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Бичлэгийн картууд (HTML) — tools/build.mjs (статик) ба applyVideos (Firestore) хоёулаа үүгээр зурна */
export function videoCardsHTML(items) {
  return items.map((item) => {
    const title = item.title.trim();
    const label = escHtml((title || 'Видео бичлэг') + ' — тоглуулах');
    const caption = title ? `<span class="video__title">${escHtml(title)}</span>` : '';
    const play = '<span class="video__play" aria-hidden="true"></span>';
    const src = localVideo(item.url) ?? hostedVideo(item.url);   // сайтын файл эсвэл админаас оруулсан — ижил карт
    if (src) {
      return `<a class="video video--short" href="${escHtml(src)}" data-video-src="${escHtml(src)}" aria-label="${label}">` +
        `<span class="video__media"><img src="${escHtml(videoPoster(src))}" alt="" loading="lazy" width="540" height="960">${play}</span>${caption}</a>`;
    }
    const id = youtubeId(item.url);
    if (!id) return '';
    return `<a class="${/\/shorts\//.test(item.url) ? 'video video--short' : 'video'}" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener" data-video-id="${id}" aria-label="${label}">` +
      `<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer">${play}${caption}</a>`;
  }).join('');
}

/** Хуудсан дээрх (статик) бичлэгүүд — admin-ий «Анхны бичлэгүүд» */
export function videoItems(doc) {
  return [...doc.querySelectorAll('#videos [data-videos] > a.video')].map((a) => ({
    url: a.dataset.videoSrc || 'https://www.youtube.com/watch?v=' + a.dataset.videoId,
    title: a.querySelector('.video__title')?.textContent || '',
    hidden: false,
  }));
}

function rememberHidden(el) {
  const entries = JSON.parse(el.getAttribute('data-content-original') || '[]');
  if (entries.some((e) => e.attr === 'hidden')) return;
  entries.push({ attr: 'hidden', value: el.getAttribute('hidden') });
  el.setAttribute('data-content-original', JSON.stringify(entries));
}

/** Зочин бичлэг тоглуулж байна уу (main.js картыг <video>/<iframe>-ээр сольсон). Тэр үед жагсаалтыг доороос нь дахин
 *  зурахгүй: амьд өгөгдөл эхний үйлдлийн дараа ирдэг тул яг дарсан бичлэг нь тасрах байсан. Дараагийн ачааллаар шинэчлэгдэнэ. */
const videoOpen = (doc) => !!doc.querySelector('#videos [data-videos] video, #videos [data-videos] iframe');

/** «Видео бичлэг» хэсэг ба цэсний «Бичлэг» холбоос: харагдах бичлэг байвал харагдана, үгүй бол нуугдана.
 *  remember — build-ийн snapshot (deployment/build.mjs): restoreContent статик хувилбарыг сэргээнэ. */
export function applyVideos(doc, items, remember = false) {
  if (videoOpen(doc)) return;
  const visible = validVideoList(items) ? items.filter((item) => !item.hidden) : [];
  const section = doc.querySelector('#videos');
  const grid = section?.querySelector('[data-videos]');
  const links = [...doc.querySelectorAll('[data-videos-link]')];
  if (remember) {
    for (const el of [...links, section].filter(Boolean)) rememberHidden(el);
    if (grid && !section.querySelector('template[data-content-videos]')) {
      const original = doc.createElement('template');
      original.dataset.contentVideos = '';
      original.innerHTML = grid.innerHTML;
      grid.after(original);
    }
  }
  for (const link of links) link.hidden = !visible.length;
  if (!grid) return;
  grid.innerHTML = videoCardsHTML(visible);
  section.hidden = !visible.length;
}

// Additional cards share the existing section grid and its original cards.
export const cardLists = [
  { key: 'service-cards', group: groups.services, name: 'Үйлчилгээний карт', grid: '.bento', item: '.svc',
    fields: [['title', 'Гарчиг'], ['text', 'Тайлбар'], ['url', 'Холбоос'], ['cta', 'Товчны нэр'], ['image', 'Зураг', true], ['alt', 'Зургийн тайлбар', true]] },
  { key: 'review-cards', group: groups.reviews, name: 'Сэтгэгдэл', grid: '.testi-grid', item: '.testi',
    fields: [['title', 'Үйлчилгээний нэр'], ['text', 'Сэтгэгдэл'], ['author', 'Нэр'], ['source', 'Эх сурвалж', true]] },
];

export function validCards(list, rows) {
  return Array.isArray(rows) && rows.length <= 30 && rows.every(row =>
    row && typeof row.hidden === 'boolean' && Number.isSafeInteger(row.position) && row.position >= 1 && row.position <= 99 &&
    list.fields.every(([key, , optional]) => typeof row[key] === 'string' &&
      (optional && row[key] === '' || row[key].trim() && safeValue(key === 'url' ? 'href' : key === 'image' ? 'src' : 'text', row[key]))));
}

export function applyCards(doc, list, rows) {
  const grid = doc.querySelector(list.grid);
  if (!grid || !validCards(list, rows)) return;
  grid.querySelectorAll('[data-added-card]').forEach(el => el.remove());
  const base = [...grid.children].filter(el => el.matches(list.item) && !el.hidden);
  const tail = [...grid.children].find(el => !el.matches(list.item)) || null;
  const visible = rows.filter(row => !row.hidden).sort((a, b) => a.position - b.position);
  const make = (tag, cls, text) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  let lastSlot = 0;
  visible.forEach((row, i) => {
    let card;
    if (list.key === 'service-cards') {
      card = make('a', row.image ? 'svc svc--featured' : 'svc');
      card.setAttribute('href', row.url);
      if (row.image) {
        const img = make('img');
        img.setAttribute('src', row.image);
        img.setAttribute('alt', row.alt);
        img.loading = 'lazy';
        card.append(img);
      }
      card.append(make('h3', '', row.title), make('p', '', row.text), make('span', 'link-arrow', row.cta));
    } else {
      card = make('article', 'testi');
      const who = make('div', 'testi__who');
      const by = make('div');
      by.append(make('strong', '', row.author), make('span', '', row.source));
      who.append(make('span', 'avatar', [...row.author.trim()][0]), by);
      card.append(make('span', 'testi__tag', row.title), make('p', '', row.text), who);
    }
    card.dataset.addedCard = '';
    lastSlot = Math.max(lastSlot, row.position - 1 - i);
    grid.insertBefore(card, base[lastSlot] || tail);
  });
}

export function renderPublicContent(doc, path, values, common, remember = false) {
  const home = pageKey(path) === 'home';
  const fields = contentFields(doc, home ? '/' : path, { includeCommon: true });
  const changes = home ? values : Object.fromEntries(fields.flatMap(field => {
    const record = field.common ? common : values;
    return Object.hasOwn(record, field.id) ? [[field.id, record[field.id]]] : [];
  }));
  applyContent(fields, changes, remember);
  if (home) {
    for (const list of cardLists) applyCards(doc, list, values[list.key]);
    // Суурь жагсаалт хадгалаагүй ч оруулсан бичлэг байж болно: тэр үед суурь = хуудсан дээрх статик картууд
    const videos = videoList(values, videoItems(doc));
    if (videos) applyVideos(doc, videos.slice(0, MAX_VIDEOS), remember);
    if (validFaq(values[FAQ_KEY])) {
      const faq = doc.querySelector('#faq .faq');
      if (remember && faq) {
        const original = doc.createElement('template');
        original.dataset.contentFaq = '';
        original.innerHTML = faq.innerHTML;
        faq.after(original);
      }
      applyFaq(doc, values[FAQ_KEY]);
    }
  } else {
    // Дэд хуудас: зөвхөн цэсний «Бичлэг» холбоос. Суурь хадгалаагүй (= статик, мэдэгдэхгүй) бол харагдах оруулсан бичлэг
    // байвал л холбоосыг ил гаргана, үгүй бол статик төлөв хэвээр.
    const videos = Object.hasOwn(common, VIDEO_KEY) ? videoList(common) : knownExtras(common).filter((item) => !item.hidden);
    if (videos && (Object.hasOwn(common, VIDEO_KEY) || videos.length)) applyVideos(doc, videos.slice(0, MAX_VIDEOS), remember);
  }
}

// Only remove baked changes when a newer record arrives. An unavailable read keeps the snapshot.
export function restoreContent(doc) {
  for (const el of doc.querySelectorAll('[data-content-original]')) {
    for (const item of JSON.parse(el.dataset.contentOriginal)) {
      if ('index' in item) {
        const node = el.childNodes[item.index];
        if (node?.nodeType === 3) node.data = item.text;
        else el.insertBefore(doc.createTextNode(item.text), node || null);
      } else if (item.value === null) el.removeAttribute(item.attr);
      else el.setAttribute(item.attr, item.value);
    }
    el.removeAttribute('data-content-original');
  }
  doc.querySelectorAll('[data-added-card]').forEach(el => el.remove());
  const videos = doc.querySelector('template[data-content-videos]');
  if (videos && !videoOpen(doc)) {
    doc.querySelector('#videos [data-videos]').innerHTML = videos.innerHTML;
    videos.remove();
  }
  for (const parent of new Set([...doc.querySelectorAll('[data-content-order]')].map(el => el.parentElement))) {
    for (const el of [...parent.children].sort((a, b) => Number(a.dataset.contentOrder) - Number(b.dataset.contentOrder))) {
      el.removeAttribute('data-content-order');
      if (el.matches('.svc,.testi,.step,.feat')) el.hidden = false;
      parent.append(el);
    }
  }
  const faq = doc.querySelector('template[data-content-faq]');
  if (faq) {
    doc.querySelector('#faq .faq').replaceChildren(faq.content.cloneNode(true));
    faq.remove();
  }
}
