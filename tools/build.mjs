#!/usr/bin/env node
// SKIN AID — build скрипт (хамааралгүй, Node 18+).
//
//   node tools/build.mjs            # HTML-ийн build хэсгүүд, эмчилгээний хуудсууд, asset хувилбар, sitemap-ийг шинэчилнэ
//   node tools/build.mjs --check    # юу ч бичихгүй: файл хуучирсан эсвэл SEO/контентын шалгалт унавал exit 1
//                                   # (.githooks/pre-push push бүрийн өмнө ажиллуулна)
//   node tools/build.mjs --preview  # content/drafts/-ийн ноорогтой хамт .preview/-д бичнэ (git-д орохгүй);
//                                   # node tools/preview.mjs-ээр харна
//
// Гараар бичсэн HTML-д зөвхөн <!-- build:NAME --> … <!-- /build:NAME --> хооронд бичнэ.
// Тэр хэсгүүдийг болон emchilgee/** файлуудыг гараар бүү засаарай — дараагийн build дарна. Эх өгөгдөл:
//   assets/js/catalog-defaults.js   (үйлчилгээ, ангилал — admin-тай хуваалцдаг)
//   assets/js/catalog-render.js     (мөрийн HTML загвар — main.js-тэй хуваалцдаг)
//   content/site.mjs                (эмнэлгийн NAP, JSON-LD-ийн баримт, байнгын хуудсууд)
//   content/pages/*.mjs             (эмчийн баталсан эмчилгээний хуудсууд), content/doctors.mjs, content/hub.mjs
//   content/static-pages.mjs        (/holboo-barih, /une-ийн текст; үнийн хүснэгт: deployment/price-list.mjs)
//   content/home.json               (нүүрний hero + «Зөвлөгөө» картууд — admin «Нүүр хуудас»-ны статик хувилбар)
//   assets/js/home-render.js        (тэдгээрийн HTML загвар — main.js, admin-тай хуваалцдаг)
//   tools/lib/layout.mjs            (header/footer — нүүр, дэд хуудас бүгд)

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { site, corePages, otherHtml } from '../content/site.mjs';
import { staticPages } from '../content/static-pages.mjs';
import { videos as homeVideos } from '../content/videos.mjs';
import { MAX_VIDEOS, validVideos, localVideo, videoPoster, videoCardsHTML } from '../assets/js/site-content.js';
import { siteHeader, siteFooter } from './lib/layout.mjs';
import { homeGraph, treatmentGraph, hubGraph, contactGraph, pricesGraph } from './lib/schema.mjs';
import { AssetStamper, BuildError, vercelIgnore } from './lib/assets.mjs';
import { checkSite, pageMeta, sourceToRegExp } from './lib/check.mjs';
import { manageRedirects, retiredRedirects } from './lib/redirects.mjs';
import { loadContent, validatePage, reviewHash, priceInfo } from './lib/content.mjs';
import { findClaims } from './lib/claims.mjs';
import { validateHome, homeAdminData } from './lib/home.mjs';
import { renderTreatment, renderHub, renderContact, renderPrices, GENERATED } from './lib/pages.mjs';
import { priceListHTML, PRICE_LIST_ID } from '../deployment/price-list.mjs';
import { PUBLIC_FILES } from '../deployment/public-files.mjs';
import { plain, wordCount } from './lib/render.mjs';
import { pagesKnowledgeModule, PAGES_KNOWLEDGE_FILE } from './lib/messenger-pages.mjs';
import { evalCasesModule, EVAL_CASES_FILE } from './lib/messenger-evals.mjs';

// Зориуд шидсэн алдаа (BuildError) → нэг мөр; бусад (catalog-defaults.js-ийн SyntaxError г.м.) → file:line-тэй stack
process.on('uncaughtException', (e) => { console.error(e instanceof BuildError ? `✗ ${e.message}` : e); process.exit(1); });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const PREVIEW = process.argv.includes('--preview');
if (CHECK && PREVIEW) throw new BuildError('--check ба --preview-ийг хамт ашиглахгүй');
const files = new Map();                         // relPath → шинэ текст (санах ойд)
const read = (rel) => (files.has(rel) ? files.get(rel) : readFileSync(join(ROOT, rel), 'utf8'));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar' }).format(new Date());

/* ---------- 1. Өгөгдөл ---------- */
function loadBrowserScript(rel, key) {
  const sandbox = { window: {}, globalThis: {} };
  sandbox.globalThis = sandbox.window;
  vm.runInNewContext(readFileSync(join(ROOT, rel), 'utf8'), sandbox, { filename: rel });
  if (!sandbox.window[key]) throw new BuildError(`${rel}: window.${key} олдсонгүй`);
  return sandbox.window[key];
}
const catalog = loadBrowserScript('assets/js/catalog-defaults.js', 'SKINAID_DEFAULTS');
const R = loadBrowserScript('assets/js/catalog-render.js', 'SKINAID_RENDER');
const H = loadBrowserScript('assets/js/home-render.js', 'SKINAID_HOME_RENDER');
// Firebase SDK: бүх gstatic import нэг хувилбартай (firebase-config.js SDK_VERSION) — өөр хувилбар холилдвол admin эвдэрнэ
const sdkErrors = (() => {
  const want = (readFileSync(join(ROOT, 'assets/js/firebase-config.js'), 'utf8').match(/SDK_VERSION = '([0-9.]+)'/) || [])[1];
  const out = [];
  for (const dir of ['assets/js', 'admin']) {
    for (const n of readdirSync(join(ROOT, dir)).filter((f) => /\.m?js$/.test(f))) {
      for (const m of readFileSync(join(ROOT, dir, n), 'utf8').matchAll(/firebasejs\/([0-9.]+)\//g)) {
        if (m[1] !== want) out.push(`${dir}/${n}: Firebase SDK ${m[1]} — firebase-config.js SDK_VERSION ${want}-тэй ижил байх ёстой`);
      }
    }
  }
  return out;
})();

/** git-д бүртгэлтэй файлууд (яг бичлэгээр). Vercel case-sensitive — локал macOS биш. */
function gitTracked() {
  try {
    return new Set(execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean));
  } catch {
    console.warn('⚠ git ls-files ажиллаагүй — asset git-д бүртгэлтэй эсэхийг шалгахгүй.');
    return null;
  }
}
const tracked = gitTracked();
const stamper = new AssetStamper(ROOT, files, { origin: site.origin, tracked, ignored: vercelIgnore(ROOT) });

/* ---------- 2. Эмчилгээний хуудсууд (content/pages; --preview үед content/drafts) ---------- */
const content = await loadContent(ROOT, { preview: PREVIEW });
const bookingOptions = (() => {
  const sel = (readFileSync(join(ROOT, 'index.html'), 'utf8').match(/<select id="f-service"[\s\S]*?<\/select>/) || [''])[0];
  return [...sel.matchAll(/<option(?![^>]*value="")[^>]*>([^<]+)<\/option>/g)].map((m) => m[1].trim());
})();
const contentErrors = [...sdkErrors], contentWarnings = [];
{ // content/pipeline.mjs: үйлчилгээ бүр нэг л хуудсанд, catalog-д байх ёстой
  const owner = new Map(), ids = new Set(catalog.treatments.map((t) => t.id));
  for (const p of content.pipeline) {
    if (p.ubServiceId != null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.ubServiceId)) contentErrors.push(`content/pipeline.mjs: ${p.slug} — ubServiceId "${p.ubServiceId}" UB Beauty-ийн үйлчилгээний id (uuid) биш`);
    for (const id of [...(p.catalogIds || []), ...(p.alsoIds || [])]) if (!ids.has(id)) contentErrors.push(`content/pipeline.mjs: ${p.slug} — "${id}" catalog-defaults.js-д алга`);
    // category = hub-ийн хэсгийн id (/emchilgee#<category>) — нүүрний карт ба хуучин URL-ын буух газар
    if (!Object.prototype.hasOwnProperty.call(catalog.cats, p.category)) contentErrors.push(`content/pipeline.mjs: ${p.slug} — category "${p.category}" catalog-defaults.js cats-д алга`);
    for (const id of p.catalogIds || []) {
      if (owner.has(id)) contentErrors.push(`content/pipeline.mjs: "${id}" ${owner.get(id)} ба ${p.slug} хоёуланд catalogIds-д байна`);
      owner.set(id, p.slug);
    }
  }
}
// retiredLegacy: зогссон үйлчилгээний хуучин URL — category нь hub дээр зурагддаг хэсэг (буух газар) байх ёстой
const retiredLegacy = retiredRedirects(content.retiredLegacy, catalog);
contentErrors.push(...retiredLegacy.errors);
{ // content/hub.mjs: эмнэлгийн мэдэгдэлгүй, тэмдэггүй, бүрэн (эхний хуудастай хамт нийтлэгдэнэ)
  const hub = content.hub;
  if (hub) {
    for (const k of ['title', 'description', 'h1']) if (typeof hub[k] !== 'string' || !hub[k].trim()) contentErrors.push(`content/hub.mjs: "${k}" хоосон`);
    if (!Array.isArray(hub.intro) || !hub.intro.length) contentErrors.push('content/hub.mjs: intro хоосон');
    const hubText = plain([hub.title, hub.description, hub.h1, hub.intro, hub.intros]);
    if (/\[\[/.test(JSON.stringify(hub))) contentErrors.push('content/hub.mjs: [[эмч: …]] тэмдэг байж болохгүй');
    for (const c of findClaims(hubText)) contentErrors.push(`content/hub.mjs: хориотой мэдэгдэл «${c.label}»: …${c.context}…`);
  }
}
const results = new Map();
for (const pg of content.pages) {
  const r = validatePage(pg, { catalog, doctors: content.doctors, bookingOptions, allPages: content.pages, today, preview: PREVIEW, pipelineSlugs: content.pipelineSlugs });
  results.set(pg.slug, r);
  // Нийтлэх гэж буй (content/pages) хуудасны алдаа = build-ийн алдаа. Ноорог (preview)-ийн асуудлыг туузанд харуулна.
  if (pg._dir === 'content/pages') contentErrors.push(...r.errors);
  contentWarnings.push(...r.warnings);
}
// Харагдах хуудсууд: build — зөвхөн шалгалтад тэнцсэн published; preview — бүгд
const catOrder = Object.keys(catalog.cats);
const visible = content.pages
  .filter((pg) => (PREVIEW ? true : results.get(pg.slug).publishable))
  .sort((a, b) => catOrder.indexOf(a.category) - catOrder.indexOf(b.category) || (a.order || 0) - (b.order || 0) || a.slug.localeCompare(b.slug));
const visibleSlugs = new Set(visible.map((p) => p.slug));
const pageUrl = (slug) => (visibleSlugs.has(slug) ? '/emchilgee/' + slug : null);
// Hub (/emchilgee) эмнэлгийн мэдэгдэлгүй (catalog-ийн нэр, тайлбар, үнэ + чиглүүлэх текст) тул эмчийн хяналт
// шаардахгүй — эмчилгээний хуудсыг хүлээлгүй нийтэлнэ (2026-11-24 SEO төлөвлөгөө 0.2: хуучин Wix хаягийн буух газар).
const hubLive = !!content.hub;
const pipelineCat = (slug) => (content.pipeline.find((p) => p.slug === slug) || {}).category;
/** Контентын дотоод холбоос: /emchilgee… нь зөвхөн харагдах (нийтлэгдсэн) хуудас руу */
const linkOk = (href) => {
  const p = href.split('#')[0];
  if (p === '/emchilgee') return hubLive;
  const m = /^\/emchilgee\/([a-z0-9-]+)$/.exec(p);
  return m ? visibleSlugs.has(m[1]) : true;
};
// content/pages-д байгаа ч алдаатай (нийтлэх нөхцөл хангахгүй) хуудас: одоо байгаа HTML-ийг ХӨНДӨХГҮЙ
// (устгахгүй, дахин үүсгэхгүй) — build алдаа өгч зогсоно. Санамсаргүй засвар live хуудсыг устгахаас сэргийлнэ.
const blocked = content.pages.filter((pg) => pg._dir === 'content/pages' && !results.get(pg.slug).publishable);
/** Нүүрний JS-д: үйлчилгээний id → хуудас, slug → захиалгын маягтын сонголт (нөөц маягт), slug → UB Beauty үйлчилгээ */
const pagesIndex = { byId: {}, opt: {}, ub: {} };
for (const pg of visible) {
  for (const id of pg.catalogIds) pagesIndex.byId[id] = '/emchilgee/' + pg.slug;
  pagesIndex.opt[pg.slug] = pg.bookingOption;
  const ub = (content.pipeline.find((p) => p.slug === pg.slug) || {}).ubServiceId;
  if (ub) pagesIndex.ub[pg.slug] = ub;
}
// Индекслэгдэх хуудсууд
const pages = [
  ...corePages,
  ...(hubLive ? [{ path: '/emchilgee', file: 'emchilgee/index.html', jsonld: 'hub' }] : []),
  ...visible.map((pg) => ({ path: '/emchilgee/' + pg.slug, file: `emchilgee/${pg.slug}/index.html`, jsonld: 'treatment' })),
];

/* ---------- 2c. Нүүрний hero + «Зөвлөгөө» картууд (content/home.json; шалгалт: tools/lib/home.mjs) ----------
   Admin «Нүүр хуудас» Firestore settings/home-д бичиж, сайт хөтөч дээр давхарлана (main.js). Энэ файл бол
   статик (Google, JS-гүй, Firestore унасан үеийн) хувилбар: settings/home-ийн hero, posts (updatedAt/updatedBy-гүй).
   Admin-ий «JSON хуулах» ба SEO 7-р үе шатны синк H.forRepo()-оор энд бичээд build хийнэ. */
const internalPaths = new Set(pages.map((p) => p.path));
const homeIssues = [];
const homeContent = (() => {
  const where = 'content/home.json';
  let raw;
  try { raw = JSON.parse(read(where)); } catch (e) { throw new BuildError(`${where}: JSON буруу — ${e.message}`); }
  const photoError = (rel) => (!existsSync(join(ROOT, rel)) ? 'файл алга'
    : tracked && !tracked.has(rel) ? 'git-д бүртгэлгүй (эсвэл том/жижиг үсэг зөрүүтэй) — `git add` хийнэ үү'
    : !H.validImg(rel) ? 'файлын нэр зөвхөн латин үсэг, тоо, . _ - (jpg/png/webp/avif)' : null);
  const r = validateHome(raw, H, { internalPaths, photoError });
  homeIssues.push(...r.errors);
  contentErrors.push(...r.errors);
  contentWarnings.push(...r.warnings);
  return r.home;
})();
// Repo-ийн хувилбарын тэмдэг: admin хадгалахдаа baseRev болгон бичнэ. Сайт дээр baseRev ≠ энэ бол repo
// (хөгжүүлэгчийн засвар, синк) admin-ий хадгалснаас хойш шинэчлэгдсэн гэсэн үг — main.js давхарлахгүй, статик ялна.
const homeRev = homeContent ? createHash('sha1').update(JSON.stringify(H.forRepo(homeContent))).digest('hex').slice(0, 12) : '';

/* ---------- 2b. admin → «Эмчилгээний хуудас» цэсийн өгөгдөл (нийтэд нээлттэй файл — нууц мэдээлэлгүй) ---------- */
if (!PREVIEW) {
  const W1 = Date.UTC(2026, 10, 9);   // 1-р долоо хоног = 2026-11-09
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const status = {
    pages: content.pipeline.map((p) => {
      const pub = visibleSlugs.has(p.slug) ? content.pages.find((x) => x.slug === p.slug) : null;
      const doc = p.reviewer ? content.doctors[p.reviewer] : null;
      const ids = pub ? pub.catalogIds : p.catalogIds || [];
      const priceIds = [...new Set([...ids, ...((pub ? pub.alsoIds : p.alsoIds) || [])])];
      return {
        slug: p.slug, h1: p.h1, primary: p.primary, week: p.week, weekStart: iso(W1 + (p.week - 1) * 7 * 864e5),
        stage: pub ? 'published' : (p.stage || 'planned'),
        reviewer: doc ? doc.name : null, reviewerConsent: !!(doc && doc.consent),
        lastReviewed: pub ? pub.lastReviewed : null, url: pub ? '/emchilgee/' + p.slug : null,
        catalogIds: ids, priceIds, sitePrice: priceInfo(priceIds.map((id) => catalog.treatments.find((t) => t.id === id)).filter(Boolean)).text,
      };
    }),
  };
  // Messenger AI-ийн мэдлэг: нийтлэгдсэн (шалгалтад тэнцсэн) хуудсын товч тайлбар, явц, хугацаа — api/ функцэд (content/ deploy-д ордоггүй)
  files.set(PAGES_KNOWLEDGE_FILE, pagesKnowledgeModule(visible));
  // Admin-ийн «Eval» (бодит Claude) — кейсүүд функцэд (tools/ deploy-д ордоггүй)
  files.set(EVAL_CASES_FILE, evalCasesModule(read('tools/evals/messenger.jsonl')));
  files.set('admin/pages-status.js', '/* generated by tools/build.mjs (эх: content/pipeline.mjs) — гараар бүү засаарай */\n' +
    'window.SKINAID_PAGES_STATUS = ' + JSON.stringify(status, null, 1).replace(/</g, '\\u003c') + ';\n');

  // admin «Нүүр хуудас»: анхны (статик) утга, сайтын зургууд (?v-тэй), дотоод хуудсууд, зөвшөөрсөн хэллэг
  if (homeContent) {
    // Сайт дээрх бичлэгүүд (admin-ий «Видео бичлэг»-ийн сонголт): assets/video/<нэр>.mp4 + ижил нэртэй .jpg нүүр зураг
    const videoDir = 'assets/video/';
    const siteVideos = (existsSync(join(ROOT, videoDir)) ? readdirSync(join(ROOT, videoDir)) : [])
      .filter((n) => n.endsWith('.mp4')).map((n) => '/' + videoDir + n).filter((v) => localVideo(v)).sort();
    for (const v of siteVideos) if (!existsSync(join(ROOT, videoPoster(v).slice(1)))) throw new BuildError(`${v}: нүүр зураг ${videoPoster(v)} алга`);
    const photoDir = 'assets/img/photos/';
    const all = (tracked ? [...tracked].filter((f) => f.startsWith(photoDir) && !f.slice(photoDir.length).includes('/'))
      : readdirSync(join(ROOT, photoDir)).map((n) => photoDir + n)).filter((f) => existsSync(join(ROOT, f)) && !/\/\./.test(f)).sort();
    for (const f of all) if (!H.validImg(f)) contentWarnings.push(`${f}: admin-ий зургийн жагсаалтад орохгүй — нэрийг латин үсэг, тоо, . _ --ээр (jpg/png/webp/avif) бичнэ үү`);
    const photos = all.filter((f) => H.validImg(f)).map((f) => stamper.withVersion('.', f));
    const stampImg = (img) => (/^https:/i.test(img) ? img : stamper.withVersion('.', img));
    files.set('admin/home-data.js', '/* generated by tools/build.mjs (эх: content/home.json) — гараар бүү засаарай */\n' +
      'window.SKINAID_HOME_DATA = ' + JSON.stringify({ rev: homeRev, ...homeAdminData(homeContent, { stampImg, photos, internalPaths }), videos: siteVideos }, null, 1).replace(/</g, '\\u003c') + ';\n');
  }
  // Хориотой үгийн дүрэм хөтөч дээр (admin) — tools/ Vercel-д байршдаггүй тул хуулбар; --check хуучирсныг илрүүлнэ.
  // Хөтөч дээр import('./claims.js') ажиллах ёстой: node:-ийн module, require ашиглахгүй.
  {
    const src = read('tools/lib/claims.mjs');
    if (/^\s*import\s|\bimport\s*\(|\brequire\s*\(/m.test(src)) throw new BuildError('tools/lib/claims.mjs: import/require ашиглахгүй — admin/claims.js болж хөтөч дээр ачаалагдана');
    files.set('admin/claims.js', '/* generated by tools/build.mjs (эх: tools/lib/claims.mjs) — гараар бүү засаарай */\n' + src);
  }
}

/* ---------- 3. build хэсгүүдийг солих ---------- */
/** pad: мөр бүрт хаах тэмдэглэгээний доголын дараа нэмэх зай (анхдагч 2; layout-д '') */
function region(html, name, body0, file, { pad = '  ' } = {}) {
  const open = `<!-- build:${name} -->`, close = `<!-- /build:${name} -->`;
  if (html.split(open).length !== 2 || html.split(close).length !== 2) {
    throw new BuildError(`${file}: ${open} … ${close} тэмдэглэгээ яг нэг удаа байх ёстой`);
  }
  const re = new RegExp(`(<!-- build:${name} -->)([\\s\\S]*?)(\\n?([ \\t]*)<!-- /build:${name} -->)`);
  const m = html.match(re);
  if (!m) throw new BuildError(`${file}: ${open} тэмдэглэгээ олдсонгүй`);
  const indent = m[4] || '';
  const body = body0.split('\n').map((l) => (l ? indent + pad + l : l)).join('\n');
  // Replacer функц: агуулга дахь `$&`, `$1`, `$$` зэргийг String.replace тайлахгүй, яг байгаагаар нь оруулна
  return html.replace(re, (_, o) => `${o}\n${body}\n${indent}${close}`);
}
/** JSON-LD-г <script> дотор аюулгүй: `<` → < (`</script`, `<!--` тэмдэглэгээг эвдэхгүй) */
const ldJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');
const asset = (p) => stamper.withVersion('.', p);   // JSON-LD-ийн logo/image → ?v=hash (immutable cache)

/**
 * Гараар бичсэн нүүрний картууд: <a … data-page="slug|hub#cat" data-fallback="#treatments" href="…">.
 * Нийтлэгдсэн хуудас → /emchilgee/slug; хуудас хараахан гараагүй бол hub-ийн ангилал (/emchilgee#<pipeline category>);
 * hub#cat → /emchilgee#cat; hub нийтлэгдээгүй бол data-fallback.
 */
function applyPageLinks(html) {
  return html.replace(/<a\b[^>]*\bdata-page="([^"]+)"[^>]*>/g, (tag, key) => {
    const fb = (tag.match(/\bdata-fallback="([^"]*)"/) || [])[1];
    if (fb === undefined) throw new BuildError(`index.html: data-page="${key}" картад data-fallback алга`);
    const [slug, anchor] = key.split('#');
    let href = fb;
    if (slug === 'hub') { if (hubLive && anchor) href = '/emchilgee#' + anchor; }
    else if (!content.pipelineSlugs.has(slug)) throw new BuildError(`index.html: data-page="${key}" — content/pipeline.mjs-д ийм хуудас алга`);
    else if (pageUrl(slug)) href = pageUrl(slug);
    else if (hubLive) href = '/emchilgee#' + pipelineCat(slug);
    return tag.replace(/\bhref="[^"]*"/, `href="${href}"`);
  });
}

{
  let html = read('index.html');
  const meta = pageMeta(html);
  const home = pages.find((p) => p.jsonld === 'home');
  const graph = homeGraph(site, catalog, { path: home.path, title: meta.title, description: meta.description }, asset);
  html = region(html, 'jsonld', `<script type="application/ld+json">\n${ldJson(graph)}\n</script>`, 'index.html');
  html = region(html, 'treat-chips', R.chips(catalog.cats).join('\n'), 'index.html');
  {
    // «Видео бичлэг»-ийн анхдагч жагсаалт (content/videos.mjs) — site-content.js-ийн ижил загвараар
    const items = homeVideos.map((v) => ({ url: v.url, title: v.title, hidden: false }));
    if (!validVideos(items)) throw new BuildError(`content/videos.mjs: бичлэг бүр /assets/video/<нэр>.mp4 эсвэл YouTube холбоос, гарчиг ≤120 тэмдэгт, нийт ≤${MAX_VIDEOS} байна`);
    for (const v of items) {
      const src = localVideo(v.url);
      if (src && !(existsSync(join(ROOT, src.slice(1))) && existsSync(join(ROOT, videoPoster(src).slice(1))))) throw new BuildError(`content/videos.mjs: ${src} эсвэл нүүр зураг нь алга`);
    }
    html = region(html, 'home-videos', items.map((v) => videoCardsHTML([v])).join('\n'), 'index.html');
    const tag = /<section class="section section--cream" id="videos"(?: hidden)?>/g;
    if ((html.match(tag) || []).length !== 1) throw new BuildError('index.html: <section id="videos"> яг нэг удаа байх ёстой');
    html = html.replace(tag, () => `<section class="section section--cream" id="videos"${items.length ? '' : ' hidden'}>`);
  }
  if (homeContent) {
    html = region(html, 'home-hero', H.hero(homeContent.hero), 'index.html');
    html = region(html, 'home-posts', H.posts(homeContent.posts || []), 'index.html');
    const heroTag = /<div data-home="hero"(?: data-home-rev="[0-9a-f]*")?>/g;
    if ((html.match(heroTag) || []).length !== 1) throw new BuildError('index.html: <div data-home="hero"> яг нэг удаа байх ёстой');
    html = html.replace(heroTag, () => `<div data-home="hero" data-home-rev="${homeRev}">`);
  }
  html = region(html, 'treat-list', catalog.treatments.map((t) => R.row(t, catalog.cats, { pages: pagesIndex.byId })).join('\n'), 'index.html');
  html = region(html, 'pages-index', `<script>window.SKINAID_PAGES=${ldJson(pagesIndex)};</script>`, 'index.html', { pad: '' });
  const homeCtx = { home: true, site, pageUrl, hubLive };
  html = region(html, 'site-header', siteHeader(homeCtx), 'index.html', { pad: '' });
  html = region(html, 'site-footer', siteFooter(homeCtx), 'index.html', { pad: '' });
  html = applyPageLinks(html);
  files.set('index.html', html);
}
// Бусад байнгын хуудас (privacy г.м.): build:site-header / site-footer тэмдэглэгээтэй бол дэд хуудасны загвар.
// render-тэй хуудсыг (/holboo-barih, /une) 4b хэсэг бүхлээр нь үүсгэнэ.
for (const pg of corePages.filter((p) => p.file !== 'index.html' && !p.render)) {
  let html = read(pg.file);
  if (!html.includes('<!-- build:site-header -->')) continue;
  const ctx = { home: false, site, pageUrl, hubLive };
  html = region(html, 'site-header', siteHeader(ctx), pg.file, { pad: '' });
  html = region(html, 'site-footer', siteFooter(ctx), pg.file, { pad: '' });
  files.set(pg.file, html);
}

/* ---------- 4. Эмчилгээний хуудас, hub үүсгэх ---------- */
const infoFor = (pg) => {
  const r = results.get(pg.slug);
  return { hash: reviewHash(pg), words: r.words, markers: r.markers.length, issues: [...r.errors, ...r.warnings].map((m) => m.replace(/^[^:]+:\s*/, '')) };
};
const previewFailed = [];
for (const pg of visible) {
  const rel = `emchilgee/${pg.slug}/index.html`;
  const doc = content.doctors[pg.reviewer];
  const reviewer = doc && doc.consent && pg.status === 'published' ? { key: pg.reviewer, doc } : null;
  const url = site.origin + '/emchilgee/' + pg.slug;
  const items = [...new Set([...(pg.catalogIds || []), ...(pg.alsoIds || [])])].map((id) => catalog.treatments.find((t) => t.id === id)).filter(Boolean);
  const graph = treatmentGraph(site, pg, {
    url, title: pg.title, description: pg.description, items, reviewer, lastReviewed: pg.lastReviewed, asset,
    summaryText: plain(pg.summary),
    crumbs: [{ name: 'Нүүр', path: '/' }, { name: 'Эмчилгээ', path: '/emchilgee' }, { name: pg.name, path: '/emchilgee/' + pg.slug }],
  });
  try {
    files.set(rel, renderTreatment(pg, {
      site, catalog, R, pageUrl, hubLive, preview: PREVIEW, reviewer, ldJson: ldJson(graph), info: infoFor(pg), relatedPages: visible, linkOk,
    }));
  } catch (e) {
    if (!PREVIEW) throw e;
    // Дутуу ноорог бусад ноорогийн preview-г зогсоохгүй. Hub, нүүр, бусад хуудас энэ URL руу аль хэдийн
    // холбогдсон тул хуудсыг хасахгүй — оронд нь алдааг харуулах түр хуудас бичнэ.
    results.get(pg.slug).errors.push(`${pg.slug}: preview үүсгэж чадсангүй — ${e.message}`);
    previewFailed.push(pg.slug);
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    files.set(rel, `<!doctype html>\n<html lang="mn"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>НООРОГ — алдаа</title></head>\n<body style="font:16px/1.5 system-ui;margin:40px"><h1>${esc(pg.slug)}: preview үүсгэж чадсангүй</h1><pre style="white-space:pre-wrap">${esc(e.message)}</pre><p><a href="/emchilgee">← Эмчилгээ</a></p></body></html>\n`);
  }
}
if (hubLive) {
  const graph = hubGraph(site, {
    url: site.origin + '/emchilgee', title: content.hub.title, description: content.hub.description, asset,
    items: visible.map((p) => ({ name: p.name, path: '/emchilgee/' + p.slug })),
    crumbs: [{ name: 'Нүүр', path: '/' }, { name: 'Эмчилгээ', path: '/emchilgee' }],
  });
  files.set('emchilgee/index.html', renderHub(content.hub, {
    site, catalog, R, pageUrl, preview: PREVIEW, pages: visible, byId: pagesIndex.byId, ldJson: ldJson(graph), linkOk,
    info: { hash: '—', words: wordCount(plain([content.hub.h1, content.hub.intro, content.hub.intros])), markers: 0, issues: [] },
  }));
}

/* ---------- 4b. Байнгын үүсгэсэн хуудсууд: /holboo-barih, /une (content/static-pages.mjs) ----------
   Эмчийн хяналт шаардахгүй: зөвхөн content/site.mjs-ийн баримт ба каталогийн нэр, хугацаа, үнэ. Текстэд хориотой
   мэдэгдэл (tools/lib/claims.mjs) байвал build алдаа өгнө. /une-ийн хүснэгтийг deploy-ийн bake Firestore-оор дахин зурна. */
for (const pg of corePages.filter((p) => p.render)) {
  const copy = staticPages[pg.render];
  const where = `content/static-pages.mjs (${pg.render})`;
  if (!copy) throw new BuildError(`content/site.mjs: ${pg.path} — render "${pg.render}" content/static-pages.mjs-д алга`);
  for (const k of ['crumb', 'title', 'description', 'h1', 'lead', 'ctaTitle', 'ctaText']) if (typeof copy[k] !== 'string' || !copy[k].trim()) throw new BuildError(`${where}: "${k}" хоосон`);
  if (/\[\[/.test(JSON.stringify(copy))) contentErrors.push(`${where}: [[эмч: …]] тэмдэг байж болохгүй`);
  for (const c of findClaims(plain(copy))) contentErrors.push(`${where}: хориотой мэдэгдэл «${c.label}»: …${c.context}…`);
  const url = site.origin + pg.path;
  const crumbs = [{ name: 'Нүүр', path: '/' }, { name: copy.crumb, path: pg.path }];
  const ctx = { site, path: pg.path, crumbs, pageUrl, hubLive, linkOk };
  const meta = { url, title: copy.title, description: copy.description, crumbs, asset };
  if (pg.render === 'contact') {
    files.set(pg.file, renderContact(copy, { ...ctx, ldJson: ldJson(contactGraph(site, meta)) }));
  } else if (pg.render === 'prices') {
    files.set(pg.file, renderPrices(copy, {
      ...ctx, priceListId: PRICE_LIST_ID,
      priceList: priceListHTML(catalog.cats, catalog.treatments, { variants: R.variants, hub: hubLive }),
      ldJson: ldJson(pricesGraph(site, catalog, { ...meta, name: copy.catalogName })),
    }));
  } else throw new BuildError(`content/site.mjs: ${pg.path} — үл мэдэх render "${pg.render}"`);
}

files.set('admin/content-pages.js', '/* generated by tools/build.mjs */\nwindow.SKINAID_CONTENT_PAGES = ' +
  JSON.stringify([...pages, { path: '/404.html' }].map(p => ({
    path: p.path,
    label: p.label || (p.path === '/' ? 'Нүүр хуудас' : p.path === '/privacy' ? 'Нууцлалын бодлого' :
      p.path === '/emchilgee' ? 'Эмчилгээний жагсаалт' : p.path === '/404.html' ? 'Олдоогүй хуудас (404)' : p.path),
  }))).replace(/</g, '\\u003c') + ';\n');

// Only published, validated copy and empty planning templates are eligible for the admin bundle.
if (!PREVIEW) {
  const drafts = Object.fromEntries(content.pipeline.map(plan => {
    const published = visible.find(p => p.slug === plan.slug);
    const base = published ? Object.fromEntries(Object.entries(published).filter(([k]) => !k.startsWith('_'))) : {
      slug: plan.slug, status: 'draft', name: plan.h1, h1: plan.h1, title: '', description: '', summary: '', ctaTitle: '',
      category: plan.category, bookingOption: plan.bookingOption, catalogIds: plan.catalogIds, alsoIds: plan.alsoIds || [],
      related: plan.related || [], reviewer: plan.reviewer || null, legacy: plan.legacy || [],
      facts: Object.fromEntries(['duration','anesthesia','sessions','downtime'].map(k => [k, ''])),
      sections: Object.fromEntries(['what','suits','contraindications','procedure','aftercare','sideEffects','price'].map(k => [k, ['']])),
      faq: Array.from({ length: 3 }, () => ({ q: '', a: [''] })),
      sources: Array.from({ length: 2 }, () => ({ title: '', publisher: '', url: '' })),
    };
    return [plan.slug, base];
  }));
  files.set('admin/clinical-sources.js', '/* generated by tools/build.mjs */\nwindow.SKINAID_CLINICAL_SOURCES = ' +
    JSON.stringify(drafts).replace(/</g, '\\u003c') + ';\n');
}

/* ---------- 5. Asset хувилбар (JS module-ууд доороос дээш) ---------- */
for (const rel of [...pages.map((p) => p.file), ...otherHtml]) {
  let html = read(rel);
  if (rel === '404.html' || pages.some((page) => page.file === rel)) {
    const route = rel === '404.html' ? ' data-content-path="/404.html"' : '';
    const script = '  <script type="module" data-site-content' + route + ' src="/assets/js/site-content-live.js"></script>\n';
    html = html.replace(/^  <script type="module" data-site-content[^\n]*\n/gm, '')
      .replace('</body>', script + '</body>');
  }
  files.set(rel, stamper.stampHtml(rel, html));
}

/* ---------- 5b. --preview: .preview/-д л бичээд дуусна ---------- */
if (PREVIEW) {
  const out = join(ROOT, '.preview');
  rmSync(out, { recursive: true, force: true });
  for (const p of pages) {
    const abs = join(out, p.file);
    if (!abs.startsWith(out + '/')) throw new BuildError(`preview зам буруу: ${p.file}`);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, files.get(p.file) ?? read(p.file));
  }
  const ok = visible.length - previewFailed.length;
  if (homeIssues.length) console.log(`⚠ content/home.json (нүүр хуудас) — ${homeIssues.length} асуудал, build-д алдаа болно:\n  - ` + homeIssues.join('\n  - '));
  console.log(`✓ Preview: ${ok} эмчилгээний хуудас .preview/-д бичигдлээ${previewFailed.length ? ` (${previewFailed.length} нь алдаатай — ${previewFailed.join(', ')}: алдааны хуудас)` : ''} (нийтлэгдэхгүй). Харах: node tools/preview.mjs`);
  for (const pg of visible) {
    const i = infoFor(pg);
    console.log(`  • /emchilgee/${pg.slug}  [${pg.status}${pg._draft ? ', ноорог' : ''}]  hash ${i.hash} · ${i.words} үг · эмчид асуух ${i.markers} · асуудал ${i.issues.length}`);
    for (const m of i.issues) console.log(`      - ${m}`);
  }
  process.exit(0);
}

/* ---------- 5c. vercel.json: хуучин (Wix) URL → нийтлэгдсэн хуудас (308) эсвэл hub-ийн ангилал (307) ---------- */
{
  // Хуучин URL: хуудасны legacy + content/pipeline.mjs-ийн legacy (нэгтгэж)
  const pipeLegacy = (slug) => ((content.pipeline.find((p) => p.slug === slug) || {}).legacy || []);
  // Хараахан гараагүй хуудасны хуучин URL → hub-ийн тухайн ангилал руу ТҮР (307) redirect: Google хуучин URL-ыг
  // индексэд үлдээсээр байгаад хуудас гармагц 308 болж тэр хуудас руу шилжинэ (hub руу байнгын redirect хийвэл
  // хуучин хаягийн жин ангиллын хуудсанд «түгжигдэнэ»). content/pages-д байгаа ч алдаатай (blocked) хуудсыг хөндөхгүй.
  const blockedSlugs = new Set(blocked.map((b) => b.slug));
  const pending = hubLive
    ? content.pipeline.filter((p) => !visibleSlugs.has(p.slug) && !blockedSlugs.has(p.slug))
      .map((p) => ({ slug: p.slug, legacy: p.legacy || [], dest: '/emchilgee#' + p.category, permanent: false }))
    : [];
  // Зогссон үйлчилгээ (content/pipeline.mjs retiredLegacy): хуудас гарахгүй тул hub-ийн ангилал руу 307 хэвээр үлдэнэ
  const retired = hubLive ? retiredLegacy.entries : [];
  const r = manageRedirects(read('vercel.json'),
    [...visible.map((pg) => ({ slug: pg.slug, legacy: [...new Set([...(pg.legacy || []), ...pipeLegacy(pg.slug)])] })), ...pending, ...retired],
    sourceToRegExp, { liveSlugs: new Set([...visibleSlugs, ...blockedSlugs]) });
  contentErrors.push(...r.errors.map((e) => 'vercel.json: ' + e));
  contentWarnings.push(...r.warnings);
  files.set('vercel.json', r.text);
}

/* ---------- 6. Эх нь байхгүй болсон эмчилгээний хуудас (emchilgee/**) ---------- */
const expected = new Set(pages.map((p) => p.file));
for (const pg of blocked) expected.add(`emchilgee/${pg.slug}/index.html`);
if (blocked.length) expected.add('emchilgee/index.html');
const stale = [];
(function walk(dir) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return;
  for (const n of readdirSync(abs)) {
    const rel = `${dir}/${n}`;
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
    else if (!n.startsWith('.') && !expected.has(rel)) stale.push(rel);
  }
})('emchilgee');
for (const t of tracked || []) if (t.startsWith('emchilgee/') && !expected.has(t) && !stale.includes(t)) stale.push(t);

/* ---------- 7. sitemap.xml (lastmod = хуудасны агуулга өөрчлөгдсөн огноо) ---------- */
const lastmodFile = 'content/lastmod.json';
const lastmod = existsSync(join(ROOT, lastmodFile)) ? JSON.parse(readFileSync(join(ROOT, lastmodFile), 'utf8')) : {};
// Зөвхөн хуудасны өөрийн агуулга (title, description, <main>) — header/footer эсвэл ?v= өөрчлөгдөхөд lastmod хөдлөхгүй
const contentHash = (html) => {
  const m = pageMeta(html);
  const main = (html.match(/<main[\s>][\s\S]*<\/main>/) || [html])[0];
  return createHash('sha1').update([m.title, m.description, main].join('\n').replace(/\?v=[0-9a-z]+/g, '')).digest('hex').slice(0, 12);
};
const nextLastmod = {};
for (const pg of pages) {
  const h = contentHash(read(pg.file));
  const prev = lastmod[pg.path];
  nextLastmod[pg.path] = prev && prev.hash === h ? prev : { hash: h, date: today };
}
files.set(lastmodFile, JSON.stringify(nextLastmod, null, 2) + '\n');
files.set('sitemap.xml', [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...pages.map((pg) => `  <url>\n    <loc>${site.origin}${pg.path}</loc>\n    <lastmod>${nextLastmod[pg.path].date}</lastmod>\n  </url>`),
  '</urlset>',
  '',
].join('\n'));

/* ---------- 8. Бичих / шалгах ---------- */
if (!CHECK && contentErrors.length) {
  console.error(`✗ ${contentErrors.length} алдаа (контент) — юу ч бичээгүй:\n  - ` + contentErrors.join('\n  - '));
  process.exit(1);
}
const changed = [];
for (const [rel, text] of files) {
  const abs = join(ROOT, rel);
  const old = existsSync(abs) ? readFileSync(abs, 'utf8') : null;
  if (old === text) continue;
  changed.push(rel);
  if (!CHECK) { mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, text); }
}
const errors = [...contentErrors];
const staleWarnings = [];
for (const rel of stale) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) {   // git-д байгаа ч дискээс устсан: commit-д устгалыг оруулах
    (CHECK ? errors : staleWarnings).push(`${rel}: дискээс устсан ч git-д байна — \`git add -A\` хийж устгалыг commit-д оруулна уу`);
    continue;
  }
  const generated = readFileSync(abs, 'utf8').includes(GENERATED);
  if (CHECK || !generated) errors.push(`${rel}: эх нь (content/pages/) алга — ${generated ? 'node tools/build.mjs устгана' : 'гараар үүсгэсэн файл, шалгаад устгана уу'}`);
  else { rmSync(abs); changed.push(`${rel} (устгав)`); }
}
// Хоосон үлдсэн emchilgee/ хавтсуудыг цэвэрлэх
if (!CHECK) {
  (function prune(dir) {
    const abs = join(ROOT, dir);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) return;
    for (const n of readdirSync(abs)) prune(`${dir}/${n}`);
    if (!readdirSync(abs).length) rmSync(abs, { recursive: true });
  })('emchilgee');
}

const check = checkSite({ root: ROOT, site, pages, otherHtml, files, catalog, tracked, strict: CHECK, publicFiles: PUBLIC_FILES });
errors.push(...check.errors);
const warnings = [...contentWarnings, ...staleWarnings, ...check.warnings];
if (warnings.length) console.warn(`⚠ ${warnings.length} анхааруулга:\n  - ` + warnings.join('\n  - '));
if (CHECK && changed.length) errors.unshift(`Build хуучирсан — дараах файлууд шинэчлэгдэх ёстой: ${changed.join(', ')} (node tools/build.mjs ажиллуулна уу)`);

if (errors.length) {
  console.error(`✗ ${errors.length} алдаа:\n  - ` + errors.join('\n  - '));
  process.exit(1);
}
console.log(CHECK ? '✓ Шалгалт амжилттай: build шинэ, SEO шалгалт алдаагүй.' : `✓ Build дууслаа. Өөрчлөгдсөн: ${changed.length ? changed.join(', ') : 'алга'}`);
