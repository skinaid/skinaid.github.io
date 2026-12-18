// Табын хугацаанд анхны танигдсан кампанит сувгийг л санана. URL, зарын ID болон хайлтын үгийг хадгалахгүй.
(() => {
  const tags = new URLSearchParams(location.search);
  const tagsToSource = new Map([['ig','instagram'],['fb','facebook'],['facebook','facebook'],['instagram','instagram'],['google','google'],['messenger','messenger']]);
  let origin = tagsToSource.get((tags.get('utm_source') || '').toLowerCase());
  if (['instagram','facebook'].includes(origin) && /^reels?$/i.test(tags.get('utm_content') || '')) origin = 'reel';
  try {
    const first = sessionStorage.getItem('skinAidFirstSource');
    if (['instagram','facebook','messenger','reel','google'].includes(first)) origin = first;
    else if (origin) sessionStorage.setItem('skinAidFirstSource',origin);
  } catch (_) { /* Одоогийн холбоосын тэмдэглэгээ хүчинтэй. */ }
  if (origin) window.SkinAidOrigin = origin;
})();
/* ==========================================================================
   SKIN AID — main.js
   Header, mobile nav, reveal animations, counters, treatment filter (rows: catalog-render.js),
   horizontal scroller, FAQ accordion, booking form (Firestore + fallback),
   settings/catalog from Firebase (assets/js/backend.js, optional — loadBackend() хойшлуулж ачаална).
   ========================================================================== */
(function () {
  'use strict';

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const smooth = reduceMotion ? 'auto' : 'smooth';
  const esc = (s) => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  /* ---------- Header: scrolled state + active link ---------- */
  const header = $('.header');
  const solidHeader = !!(header && header.hasAttribute('data-solid'));   // дэд хуудас: үргэлж цагаан дэвсгэртэй
  const totop = $('.totop');
  const onScroll = () => {
    const y = window.scrollY || document.documentElement.scrollTop;
    if (header) header.classList.toggle('is-scrolled', solidHeader || y > 24);
    if (totop) totop.classList.toggle('is-visible', y > 600);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  if (totop) totop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: smooth }));

  // Active section highlighting
  const navLinks = $$('.nav a[href^="#"]');
  const sections = navLinks.map(a => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean);
  if ('IntersectionObserver' in window && sections.length) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          navLinks.forEach(a => a.classList.toggle('is-active', a.getAttribute('href') === '#' + e.target.id));
        }
      });
    }, { rootMargin: '-40% 0px -55% 0px' });
    sections.forEach(s => spy.observe(s));
  }

  /* ---------- Mobile drawer ---------- */
  const burger = $('.burger');
  const drawer = $('.drawer');
  if (burger && drawer) {
    const close = () => { burger.setAttribute('aria-expanded', 'false'); drawer.classList.remove('is-open'); document.body.style.overflow = ''; };
    burger.addEventListener('click', () => {
      const open = burger.getAttribute('aria-expanded') === 'true';
      if (open) return close();
      burger.setAttribute('aria-expanded', 'true');
      drawer.classList.add('is-open');
      document.body.style.overflow = 'hidden';
    });
    $$('a', drawer).forEach(a => a.addEventListener('click', close));
    window.addEventListener('resize', () => { if (window.innerWidth > 960) close(); });
  }

  // Шүүлтийн chip-үүд HTML-д `hidden` (JS-гүй үед ажиллахгүй товч харуулахгүй). Reveal хэмжихээс өмнө гаргана,
  // эс тэгвээс нуугдсан элемент «дэлгэц дээр» гэж тооцогдоод анимейшнгүй гарна.
  const chipsEarly = $('#treatChips');
  if (chipsEarly && window.SKINAID_RENDER && $('#treatList')) chipsEarly.hidden = false;

  /* ---------- Reveal on scroll ---------- */
  // Агуулга анхдагчаар харагдана. Зөвхөн дэлгэцээс доор байгааг түр нууж (.is-pending), харагдах үед гаргана.
  // Observer-гүй хөтөч эсвэл reduced motion үед юуг ч нуухгүй.
  const pending = new Set();
  const show = (el) => { if (pending.delete(el)) el.classList.remove('is-pending'); };
  const io = !reduceMotion && 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    entries.forEach(e => { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }) : null;
  // Дараа нь DOM-д орсон элементэд ч ажиллана (admin-аас ирсэн «Зөвлөгөө» картууд — applyHome)
  const watchReveal = (el) => {
    if (!io || el.getBoundingClientRect().top < window.innerHeight * 0.95) return;   // эхний дэлгэц: хөдөлгөхгүй
    el.style.transition = 'none';
    el.classList.add('is-pending');
    pending.add(el);
    io.observe(el);
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = ''; }));
  };
  $$('.reveal').forEach(watchReveal);
  // Fallback: scroll/resize дээр ч шалгана (observer-ийг сааруулдаг хөтчид)
  let revealTick = 0;
  const revealInView = () => {
    if (!pending.size) return;
    const now = Date.now(); if (now - revealTick < 120) return; revealTick = now;
    const h = window.innerHeight;
    pending.forEach(el => { const r = el.getBoundingClientRect(); if (r.top < h - 40 && r.bottom > 0) show(el); });
  };
  window.addEventListener('scroll', revealInView, { passive: true });
  window.addEventListener('resize', revealInView);

  /* ---------- Count-up numbers ---------- */
  const fmtCount = (n) => Math.round(n).toLocaleString('en-US');   // home-render.js fmtNum()-тэй ижил (1,200)
  const runCounter = (el) => {
    const target = parseFloat(el.dataset.count);
    const suffix = el.dataset.suffix || '';
    if (!isFinite(target)) return;
    const dur = 1400; const start = performance.now();
    const step = (t) => {
      if (!el.isConnected) return;   // applyHome солисон хуучин элемент
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = fmtCount(target * eased) + suffix;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const co = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    entries.forEach(e => { if (e.isIntersecting) { runCounter(e.target); co.unobserve(e.target); } });
  }, { threshold: 0.6 }) : null;
  // Дараа нь солигдсон статистикт ч ажиллана (applyHome)
  const countUp = (el) => {
    if (co) co.observe(el);
    else el.textContent = fmtCount(parseFloat(el.dataset.count) || 0) + (el.dataset.suffix || '');
  };
  $$('[data-count]').forEach(countUp);

  /* ---------- Marquee pause ---------- */
  const mq = $('.marquee'); const mqBtn = $('.marquee__pause');
  if (mq && mqBtn) mqBtn.addEventListener('click', () => {
    const paused = mq.classList.toggle('is-paused');
    mqBtn.setAttribute('aria-pressed', String(paused));
    mqBtn.setAttribute('aria-label', paused ? 'Гүйлгээг үргэлжлүүлэх' : 'Гүйлгээг зогсоох');
  });

  /* ---------- Horizontal scroller buttons ---------- */
  $$('[data-scroller]').forEach(wrap => {
    const track = $('.scroller', wrap);
    if (!track) return;
    const amount = () => Math.min(track.clientWidth * 0.8, 660);
    $$('[data-dir]', wrap).forEach(btn => {
      btn.addEventListener('click', () => {
        track.scrollBy({ left: btn.dataset.dir === 'next' ? amount() : -amount(), behavior: smooth });
      });
    });
  });

  /* ---------- Treatment list with category filter ---------- */
  // Анхны утга: assets/js/catalog-defaults.js (сайт + admin хоёулаа ашиглана).
  // Бүх мөрийг tools/build.mjs статик HTML болгон бичдэг (#treatList[data-ssr]) — хайлтын робот JS-гүйгээр
  // харна. Энд зөвхөн шүүлт/12-ын хязгаарыг `hidden`-ээр хийнэ. Firestore `settings/catalog` ирвэл
  // applyCatalog() TREATMENTS-ийг сольж ижил загвараар (catalog-render.js) дахин зурна.
  const DEFAULTS = window.SKINAID_DEFAULTS || { cats: {}, treatments: [], packages: [] };
  const CATS = DEFAULTS.cats || {};
  const RENDER = window.SKINAID_RENDER;
  // Нийтлэгдсэн эмчилгээний хуудсууд (build: index.html-ийн <!-- build:pages-index -->)
  const PAGES = (window.SKINAID_PAGES && window.SKINAID_PAGES.byId) || {};
  const ROW_OPTS = { pages: PAGES };
  let TREATMENTS = (DEFAULTS.treatments || []).slice();
  let renderTreatments = () => {};

  const listEl = $('#treatList');
  const chipsEl = $('#treatChips');
  const moreBtn = $('#treatMore');
  if (listEl && chipsEl && RENDER) {
    let active = 'all';
    let expanded = false;
    const LIMIT = 12;

    const draw = () => { listEl.innerHTML = TREATMENTS.map(t => RENDER.row(t, CATS, ROW_OPTS)).join(''); };
    const apply = () => {
      let matched = 0, shown = 0;
      $$('.row', listEl).forEach(row => {
        const match = active === 'all' || row.dataset.c === active;
        if (match) matched++;
        const visible = match && (expanded || active !== 'all' || matched <= LIMIT);
        row.hidden = !visible;
        if (visible) shown++;
      });
      const empty = $('.list-empty', listEl);
      if (!shown && !empty) listEl.insertAdjacentHTML('beforeend', '<p class="list-empty">Энэ ангилалд үйлчилгээ олдсонгүй.</p>');
      if (shown && empty) empty.parentNode.removeChild(empty);
      const st = $('#treatStatus'); if (st) st.textContent = shown + ' үйлчилгээ харуулж байна';
      if (moreBtn) moreBtn.hidden = !(active === 'all' && !expanded && matched > LIMIT);
    };

    if (!listEl.hasAttribute('data-ssr') || !$('.row', listEl)) draw();
    if (!$('.chip', chipsEl)) chipsEl.innerHTML = RENDER.chips(CATS).join('');
    chipsEl.addEventListener('click', (e) => {
      const b = e.target.closest('.chip'); if (!b) return;
      active = b.dataset.cat;
      $$('.chip', chipsEl).forEach(c => { const on = c === b; c.classList.toggle('is-active', on); c.setAttribute('aria-pressed', String(on)); });
      apply();
    });
    if (moreBtn) moreBtn.addEventListener('click', () => {
      expanded = true; apply();
      const first = $$('.row', listEl).filter(r => !r.hidden)[LIMIT];
      if (first) first.focus();
    });
    // Chip, «Бүгдийг харах» нь HTML-д `hidden` — JS ажиллахгүй үед ажиллахгүй товч харагдахгүй (бүх 50 мөр харагдана)
    chipsEl.hidden = false;
    apply();
    // Firestore-оос өөр жагсаалт ирвэл дахин зурна; гар (keyboard) фокус мөр дээр байсан бол хадгална
    renderTreatments = () => {
      const a = document.activeElement;
      // Олон хувилбартай карт (<div class="row row--multi">): фокус дотор нь (summary / холбоос) байж болно
      const rowEl = a && a !== listEl && listEl.contains(a) ? (a.id ? a : a.closest('.row')) : null;
      const focusId = rowEl ? rowEl.id : '';
      const sub = rowEl && rowEl !== a ? (a.matches('summary') ? 'summary' : a.matches('.row__link') ? '.row__link' : '') : '';
      const openIds = $$('.row--multi details[open]', listEl).map(d => d.closest('.row').id).filter(Boolean);
      draw();
      openIds.forEach(id => { const d = document.getElementById(id)?.querySelector('details'); if (d) d.open = true; });
      apply();
      if (!focusId) return;
      const same = document.getElementById(focusId);
      const target = (same && !same.hidden) ? ((sub && $(sub, same)) || same) : ($$('.row', listEl).find(r => !r.hidden) || $('.chip.is-active', chipsEl));
      if (target) target.focus({ preventScroll: true });
    };
  }

  /* Service cards -> preselect matching filter chip */
  $$('.svc[data-cat]').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // шинэ таб г.м.
      if (card.getAttribute('href') !== '#treatments') return;   // эмчилгээний хуудас руу холбогдсон карт
      const chip = chipsEl && !chipsEl.hidden && $(`[data-cat="${card.dataset.cat}"]`, chipsEl);
      if (!chip) return;
      e.preventDefault();
      chip.click();
      chip.focus({ preventScroll: true });   // гарын хэрэглэгч шүүсэн жагсаалтаас үргэлжлүүлнэ
      chipsEl.scrollIntoView({ behavior: smooth, block: 'start' });
    });
  });

  /* ---------- Видео бичлэг: зураг дээр дарахад тоглуулагчийг газар дээр нь нээнэ (сайтын бичлэг, админаас оруулсан
     бичлэг эсвэл YouTube). Газар дээрээ тоглох эхийн хоёр хэв нь site-content.js-ийнхтэй ЯГ ижил байх ёстой
     (tools/test/video-gates.test.mjs тулгана): зөвхөн сайтын файл эсвэл хадгалах сангийн серверээс өгсөн нэр. ---------- */
  const VIDEO_LOCAL = /^\/assets\/video\/[a-z0-9][a-z0-9-]{0,60}\.mp4(?:\?v=[a-f\d]+)?$/;
  const VIDEO_HOSTED = /^https:\/\/5zpkqq2ikwuk26te\.public\.blob\.vercel-storage\.com\/video\/[0-9a-f]{32}\.mp4$/;
  // Оруулсан бичлэгийг админ устгасны дараа ч хуудасны өмнөх хувилбарт карт нь үлдсэн байж болно (файл нь алга).
  // Тэр картыг авна (нуухгүй — :only-child / :has() загвар хэвээр ажиллана); сүүлчийнх бол хэсэг, цэсний холбоосыг нууна.
  const dropVideo = (el) => {
    const grid = el.parentElement;
    el.remove();
    if (!grid || !grid.matches('[data-videos]') || grid.children.length) return;
    const section = grid.closest('#videos');
    if (section) section.hidden = true;
    document.querySelectorAll('[data-videos-link]').forEach((link) => { link.hidden = true; });
  };
  const hostedCard = (img) => {
    const card = img.closest('a.video[data-video-src]');
    return card && VIDEO_HOSTED.test(card.dataset.videoSrc) ? card : null;
  };
  // Файл ҮНЭХЭЭР устсан (хадгалах сан бичлэгийн файлд 404 гэж хариулсан) үед л картыг авна. Түр алдаа (5xx, 429, сүлжээ
  // тасрах, зар хориглогч) бол карт үлдэнэ — дараагийн ачаалалтад дахин харагдана. Зөвхөн VIDEO_HOSTED-ийг давсан хаягийг
  // шалгана (HEAD: файлыг татахгүй). Сан CORS-оор (`*`) хариулдаг, 404 нь кэшлэгддэггүй (2026-12-18 шалгасан).
  const dropIfGone = (el, src) => {
    if (!window.fetch || !VIDEO_HOSTED.test(src)) return;
    fetch(src, { method: 'HEAD', cache: 'no-store', credentials: 'omit' })
      .then((r) => { if (r.status === 404 && el.isConnected) dropVideo(el); }, () => {});
  };
  // Зургийн `error` дээш хөөрдөггүй тул барих шатанд сонсоно: нүүр зураг ачаалагдсангүй → бичлэг устсан эсэхийг шалгана
  document.addEventListener('error', (event) => {
    const card = event.target && event.target.tagName === 'IMG' && hostedCard(event.target);
    if (card) dropIfGone(card, card.dataset.videoSrc);
  }, true);
  // Энэ скрипт ажиллахаас өмнө аль хэдийн ачаалагдаж чадаагүй зураг
  document.querySelectorAll('#videos a.video[data-video-src] img').forEach((img) => {
    const card = img.complete && !img.naturalWidth && hostedCard(img);
    if (card) dropIfGone(card, card.dataset.videoSrc);
  });

  document.addEventListener('click', (event) => {
    const card = event.target.closest && event.target.closest('a.video[data-video-id], a.video[data-video-src]');
    if (!card || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    const box = document.createElement('div');
    box.className = card.className;
    const src = card.dataset.videoSrc;
    if (src) {
      const hosted = VIDEO_HOSTED.test(src);
      if (!hosted && !VIDEO_LOCAL.test(src)) return;
      event.preventDefault();
      // Нэг удаад нэг бичлэг тоглоно
      document.querySelectorAll('#videos video').forEach((v) => v.pause());
      const video = document.createElement('video');
      video.src = src;
      video.controls = true;
      video.autoplay = true;
      video.playsInline = true;
      video.preload = 'auto';
      const poster = card.querySelector('img');
      if (poster) video.poster = poster.currentSrc || poster.src;
      video.setAttribute('aria-label', card.getAttribute('aria-label') || 'Видео бичлэг');
      video.addEventListener('play', () => document.querySelectorAll('#videos video').forEach((v) => { if (v !== video) v.pause(); }));
      // Оруулсан бичлэгийн файл алга (устгасан) бол хоосон тоглуулагч үлдээхгүй; түр алдаа бол хэвээр үлдээнэ
      if (hosted) {
        video.addEventListener('error', () => {
          if (video.error && video.error.code === 4) dropIfGone(box, src);
        });
      }
      // Холбоосыг (a) div болгоно — тоглуулагчийн товч холбоос дотор байж болохгүй; гарчиг хэвээр доор нь үлдэнэ
      while (card.firstChild) box.append(card.firstChild);
      (box.querySelector('.video__media') || box).replaceChildren(video);
      card.replaceWith(box);
      const started = video.play();
      if (started && started.catch) started.catch(() => {});
      video.focus();
      return;
    }
    const id = card.dataset.videoId;
    if (!/^[\w-]{11}$/.test(id)) return;
    event.preventDefault();
    const frame = document.createElement('iframe');
    frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
    frame.title = card.getAttribute('aria-label') || 'Видео бичлэг';
    frame.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    box.append(frame);
    card.replaceWith(box);
    frame.focus();
  });

  /* ---------- FAQ accordion ---------- */
  document.addEventListener('click', (event) => {
    const q = event.target.closest('.faq__q');
    if (!q) return;
    const item = q.closest('.faq__item');
    const open = item.classList.contains('is-open');
    $$('.faq__item.is-open').forEach((row) => {
      row.classList.remove('is-open');
      $('.faq__q', row).setAttribute('aria-expanded', 'false');
    });
    if (!open) {
      item.classList.add('is-open');
      q.setAttribute('aria-expanded', 'true');
    }
  });

  /* ---------- Site settings (Firestore settings/site, optional) ---------- */
  // Анхдагч утга HTML-тэй ижил; settings/site баримт байвал applySite() шинэчилнэ.
  const SITE = { phone: '7600-0505', email: 'info@skinaid.mn', messenger: 'https://m.me/Skinaid.mn', bookingEnabled: true };
  const telHref = (phone) => {
    const d = String(phone || '').replace(/[^0-9+]/g, '');
    if (d.startsWith('+')) return 'tel:' + d;
    if (d.startsWith('976') && d.length === 11) return 'tel:+' + d;   // «976 7600 0505» — улсын код аль хэдийн бий
    return 'tel:+976' + d;
  };
  let manualMode = () => {};   // маягтын хэсэгт тодорхойлогдоно: Firestore-гүй «өөрөө дамжуулах» горим
  const hideEl = (el) => { el.style.display = 'none'; };
  const applySite = (site) => {
    if (!site || typeof site !== 'object') return;
    if (typeof site.bookingEnabled === 'boolean') SITE.bookingEnabled = site.bookingEnabled;
    if (SITE.bookingEnabled === false) manualMode();
    const hours = typeof site.hours === 'string' ? site.hours.trim() : '';
    if (hours) $$('[data-site~="hours"]').forEach(el => { el.textContent = hours; });
    const phone = typeof site.phone === 'string' ? site.phone.trim() : '';
    if (phone) {
      SITE.phone = phone;
      $$('[data-site~="phone"]').forEach(el => { el.textContent = phone; });
      $$('[data-site~="tel"]').forEach(el => { el.href = telHref(phone); });
    }
    const email = typeof site.email === 'string' ? site.email.trim() : '';
    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      SITE.email = email;
      $$('[data-site~="email"]').forEach(el => { el.textContent = email; });
      $$('[data-site~="mailto"]').forEach(el => { el.href = 'mailto:' + email; });
    }
    if (site.promoEnabled === false) {
      const promo = $('#promo'); if (promo) hideEl(promo);
      $$('a[href="#promo"]').forEach(a => hideEl(a.closest('li') || a));
    }
  };
  const applyCatalog = (cat) => {
    if (!cat || typeof cat !== 'object') return;
    if (Array.isArray(cat.services)) {   // хадгалсан массив байвал тэр нь эцсийн: хоосон бол сайт ч хоосон харуулна
      const list = cat.services
        .filter(sv => sv && typeof sv === 'object' && !sv.hidden && typeof sv.n === 'string' && sv.n.trim())
        .map(sv => ({
          id: String(sv.id || ''),
          c: Object.prototype.hasOwnProperty.call(CATS, sv.c) ? sv.c : 'minor',
          n: sv.n.trim(), d: typeof sv.d === 'string' ? sv.d : '',
          t: typeof sv.t === 'string' ? sv.t : '', p: typeof sv.p === 'string' ? sv.p : '',
          v: Array.isArray(sv.v) ? sv.v : undefined,   // UB Beauty-ийн хувилбарууд — catalog-render.js шүүнэ
        }));
      TREATMENTS = list;
      // Дэлгэц дээрх мөрүүдтэй (build-ийн статик HTML) яг ижил бол дахин зурахгүй — фокус, анимейшн хэвээр.
      // Харьцуулалт DOM-оос: build хуучирсан (catalog-defaults.js засаад build мартсан) үед ч Firestore засна.
      if (RENDER && listEl) {
        const rowSig = (root) => JSON.stringify($$('.row', root).map(r => [r.id, r.dataset.c, r.getAttribute('href'), r.textContent]));
        const tpl = document.createElement('template');
        tpl.innerHTML = list.map(t => RENDER.row(t, CATS, ROW_OPTS)).join('');
        if (rowSig(tpl.content) !== rowSig(listEl)) renderTreatments();
      }
    }
    if (Array.isArray(cat.packages)) {
      cat.packages.forEach(pk => {
        if (!pk || typeof pk !== 'object' || typeof pk.id !== 'string') return;
        const card = $(`[data-pack="${CSS.escape(pk.id)}"]`);
        if (!card) return;
        if (pk.hidden) { hideEl(card); return; }
        const price = $('.pack__price strong', card);
        if (price && typeof pk.price === 'string' && pk.price.trim()) price.textContent = pk.price.trim();
        const title = $('h3', card);
        if (title && typeof pk.name === 'string' && pk.name.trim()) {
          const [first, ...rest] = pk.name.trim().split(' ');
          title.textContent = first + (rest.length ? ' ' : '');
          if (rest.length) { const em = document.createElement('em'); em.textContent = rest.join(' '); title.appendChild(em); }
        }
      });
      const visible = $$('[data-pack]').filter(c => c.style.display !== 'none').length;
      const cnt = $('[data-pack-count]'); if (cnt) cnt.textContent = visible + ' онцгой багц';
      if (visible === 0) { const promo = $('#promo'); if (promo) hideEl(promo); $$('a[href="#promo"]').forEach(a => hideEl(a.closest('li') || a)); }
    }
  };
  /* ---------- Нүүрний hero + «Зөвлөгөө» картууд (Firestore settings/home ← admin «Нүүр хуудас») ----------
     Статик HTML-ийг build (content/home.json) ЯГ ЭНЭ загвараар (home-render.js) бичдэг. Энд зөвхөн ялгаатай
     хэсгийг солино: admin-ий утга repo-той ижил бол DOM-д хүрэхгүй (анивчилт, CLS, фокус алдагдахгүй). */
  const HOME = window.SKINAID_HOME_RENDER;
  // Харьцуулах тамга: ?v=hash, зай, reveal-ийн түр төлөв, тоолуурын явцын текстийг тооцохгүй
  const homeSig = (el) => {
    const c = el.cloneNode(true);
    [c, ...c.querySelectorAll('*')].forEach(x => {
      x.classList.remove('is-pending'); if (!x.classList.length) x.removeAttribute('class');
      x.removeAttribute('style');
      if (x.hasAttribute('data-count')) x.textContent = '';
    });
    return c.outerHTML.replace(/\?v=[0-9a-z]+/g, '').replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();
  };
  /**
   * container-ийн хүүхдүүдийг html-ээр шинэчилнэ. Хүүхэд бүрийг түлхүүрээр (data-home, эсвэл байрлал) тулгаж,
   * ижил хэсгийг хэвээр үлдээнэ — зөвхөн өөрчлөгдсөнийг солино. Шинээр орсон элементүүдийг буцаана.
   */
  const patchHome = (container, html) => {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const next = Array.from(tpl.content.children), prev = Array.from(container.children);
    const key = (el, i) => el.dataset.home || el.tagName + '#' + i;
    const old = new Map(prev.map((el, i) => [key(el, i), el]));
    const fresh = [];
    const result = next.map((n, i) => {
      const o = old.get(key(n, i));
      if (o && o.tagName === n.tagName && homeSig(o) === homeSig(n)) return o;
      fresh.push(n);
      return n;
    });
    if (!fresh.length && result.length === prev.length) return [];
    const focused = document.activeElement && container.contains(document.activeElement) ? document.activeElement : null;
    if (result.length === prev.length && result.every((el, i) => el === prev[i] || fresh.includes(el))) {
      result.forEach((el, i) => { if (el !== prev[i]) prev[i].replaceWith(el); });
    } else {
      container.replaceChildren(...result);
    }
    // Хасагдсан хуучин элементүүдийг reveal/тоолуурын ажиглалтаас чөлөөлнө (scroll бүрт тасархай node хэмжихгүй)
    prev.filter(el => !result.includes(el)).forEach(el => [el, ...el.querySelectorAll('*')].forEach(x => {
      if (pending.delete(x) && io) io.unobserve(x);
      if (co) co.unobserve(x);
    }));
    if (focused && !container.contains(document.activeElement)) {   // фокус body руу унахгүй (гарын хэрэглэгч)
      if (focused.isConnected) focused.focus({ preventScroll: true });
      else {
        container.tabIndex = -1;
        container.addEventListener('blur', () => container.removeAttribute('tabindex'), { once: true });
        container.focus({ preventScroll: true });
      }
    }
    return fresh;
  };
  const applyHome = (raw) => {
    if (!HOME || !raw || typeof raw !== 'object') return;
    const heroEl = $('[data-home="hero"]'), postsEl = $('[data-home="posts"]');
    // Admin хадгалснаас хойш repo-ийн хувилбар (content/home.json) шинэчлэгдсэн бол статик HTML ялна:
    // хөгжүүлэгчийн засвар, синк хийсэн хувилбарыг Firestore-ийн хуучин хуулбар дарахгүй.
    const rev = heroEl ? heroEl.getAttribute('data-home-rev') : '';
    if (rev && typeof raw.baseRev === 'string' && raw.baseRev && raw.baseRev !== rev) return;
    let h;
    try { h = HOME.norm(raw); } catch (_) { return; }
    if (!h) return;
    if (heroEl && h.hero) {
      patchHome(heroEl, HOME.hero(h.hero)).forEach(el => $$('[data-count]', el).forEach(countUp));
    }
    // Бүх карт нуугдсан бол картын хэсэг хоосон үлдэнэ; гарчиг, Facebook холбоос, цэсний #blog холбоос ажилласаар
    if (postsEl && h.posts) patchHome(postsEl, HOME.posts(h.posts)).forEach(watchReveal);
  };
  const applySettings = (s) => {
    if (!s) return;
    $$('[data-static-hide]').forEach(el => {
      const pending = el.dataset.staticHide.split(' ').filter(key => !Object.hasOwn(s, key));
      if (!pending.length) { el.hidden = false; el.removeAttribute('data-static-hide'); }
      else el.dataset.staticHide = pending.join(' ');
    });
    applySite(s.site); applyCatalog(s.catalog); applyHome(s.home);
  };
  document.addEventListener('skinaid:settings', (e) => applySettings(e.detail));
  if (window.SkinAidBackend && window.SkinAidBackend.settings) applySettings(window.SkinAidBackend.settings);

  /* ---------- Firebase (backend.js): хуудас зурагдсаны ДАРАА ачаална ----------
     backend.js нь Firebase, App Check (reCAPTCHA Enterprise)-ийг ачаалж settings/site, settings/catalog-ийг уншина
     (дээрх applySettings). Эхэнд <script type="module">-оор ачаалахад анхны зурагдалт эдгээр скриптийн ард хоцорч
     PageSpeed-ийн гар утасны FCP 6+ с болж байсан (2026-11-25; /privacy — backend-гүй — 0.9 с). `load`-ын дараа шууд
     ачаалахад reCAPTCHA-ийн урт ажил эхний ачааллын үед үлдэж компьютерийн TBT 300 ms (оноо 85) байсан (2026-11-29).
     Тиймээс зөвхөн нүүрэнд (#bookForm байгаа үед) хэрэглэгчийн эхний үйлдэл (гүйлгэх, дарах, товч), нөөц маягтад хүрэх,
     эсвэл `load`-аас 8 с-ийн дараа (сул үед) — аль түрүүлсэнд ачаална. Замын ?v=-г build тавина. */
  let backendPromise = null;
  const loadBackend = () => {
    if (!backendPromise) {
      backendPromise = import('/assets/js/backend.js?v=88b7b310')
        .then(() => window.SkinAidBackend || null)
        .catch(() => { document.dispatchEvent(new Event('skinaid:backend-failed')); return null; });
    }
    return backendPromise;
  };
  // booking.js (онлайн захиалга амжилттай болсны дараах хуулбар) ижил ачаалагчийг ашиглана — backend.js нэг л удаа ачаалагдана
  window.SkinAidLoadBackend = loadBackend;
  if ($('#bookForm')) {
    const FIRST_INPUT = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'];
    const kick = () => {
      FIRST_INPUT.forEach((ev) => window.removeEventListener(ev, kick));
      loadBackend();
    };
    FIRST_INPUT.forEach((ev) => window.addEventListener(ev, kick, { passive: true, once: true }));
    const later = () => setTimeout(() => (window.requestIdleCallback ? window.requestIdleCallback(kick, { timeout: 2000 }) : kick()), 8000);
    if (document.readyState === 'complete') later(); else window.addEventListener('load', later, { once: true });
    $('#bookForm').addEventListener('focusin', kick, { once: true });
  }

  /* ---------- Booking form: Firestore-д бичнэ, бүтэлгүйтвэл сувгуудын panel ---------- */
  const form = $('#bookForm');
  if (form) {
    const ok = $('.form__ok', form);
    const submitBtn = $('button[type="submit"]', form);
    const bookStatus = $('#bookStatus');
    const lastNameEl = $('#f-last-name', form), nameEl = $('#f-name', form), phoneEl = $('#f-phone', form);
    let submitLabel = submitBtn ? submitBtn.textContent : '';
    let busy = false;

    // Эмчилгээний хуудасны «Цаг захиалах» → /?svc=<slug>#contact: үйлчилгээг урьдчилан сонгож, URL-ийг цэвэрлэнэ
    const svcParam = new URLSearchParams(location.search).get('svc');
    if (svcParam) {
      const want = (window.SKINAID_PAGES && window.SKINAID_PAGES.opt && window.SKINAID_PAGES.opt[svcParam]) || '';
      const sel = $('#f-service', form);
      // preselected: үйлчлүүлэгч онлайн маягтад өөр үйлчилгээ сонгосон бол booking.js-ийн нөөц руу шилжүүлэлт дарна
      if (want && sel && Array.from(sel.options).some(o => o.text === want)) { sel.value = want; sel.dataset.preselected = '1'; }
      // Онлайн захиалга (booking.js, module — main.js-ийн дараа ажиллана) URL цэвэрлэгдсэний дараа ч slug-ийг мэдэх
      const ub = document.getElementById('ubForm');
      if (ub) ub.dataset.svc = svcParam;
      try { const u = new URL(location.href); u.searchParams.delete('svc'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (_) { /* file:// г.м. */ }
    }

    const setBusy = (on) => {
      busy = on;
      if (bookStatus) bookStatus.textContent = on ? 'Хүсэлт илгээж байна…' : '';
      if (!submitBtn) return;
      submitBtn.disabled = on;
      submitBtn.setAttribute('aria-busy', String(on));
      submitBtn.textContent = on ? 'Илгээж байна…' : submitLabel;
    };
    // Firestore ашиглахгүй горим (admin унтраасан эсвэл backend.js ачаалагдаагүй): маягтын текст өмнөх «өөрөө дамжуулах» хэлбэрт
    manualMode = () => {
      const p = $('p', form); if (p) p.textContent = 'Маягтаа бөглөөд Messenger, и-мэйл эсвэл утсаар бидэнд дамжуулна уу. Зөвлөх тантай холбогдож цагийг баталгаажуулна.';
      submitLabel = 'Үргэлжлүүлэх';
      if (submitBtn && !busy) submitBtn.textContent = submitLabel;
    };
    document.addEventListener('skinaid:backend-failed', manualMode);
    [nameEl, phoneEl].forEach(el => { if (el) el.addEventListener('input', () => el.setCustomValidity('')); });
    lastNameEl?.addEventListener('input', () => nameEl?.setCustomValidity(''));
    const withTimeout = (p, ms) => new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('timeout')), ms);
      Promise.resolve(p).then(v => { clearTimeout(t); res(v); }, err => { clearTimeout(t); rej(err); });
    });
    const buildText = (d) => [
      'Цаг захиалах хүсэлт — SkinAid',
      'Нэр: ' + (d.name || '-'),
      'Утас: ' + (d.phone || '-'),
      'Үйлчилгээ: ' + (d.service || '-'),
      'Хүссэн огноо: ' + (d.date || 'тохиролцоно'),
      d.message ? 'Нэмэлт: ' + d.message : '',
    ].filter(Boolean).join('\n');
    const finish = () => {
      form.classList.add('is-sent');
      ok.tabIndex = -1;
      ok.focus({ preventScroll: true });
      form.closest('.form').scrollIntoView({ behavior: smooth, block: 'center' });
    };
    const wireEdit = () => {
      const b = $('[data-edit]', ok);
      if (b) b.addEventListener('click', () => {
        form.classList.remove('is-sent'); ok.classList.remove('form__ok--warn');
        if (nameEl) nameEl.focus({ preventScroll: true });   // фокус панелтай хамт алга болохгүй
      });
    };

    // Амжилттай: хүсэлт Firestore-д бүртгэгдсэн
    const showSuccess = (d) => {
      ok.classList.remove('form__ok--warn');
      ok.innerHTML = `<strong>Баярлалаа, ${esc(d.name || 'эрхэм үйлчлүүлэгч')}!</strong><br>
        Хүсэлт тань бүртгэгдлээ. Зөвлөх <strong>${esc(d.phone || '')}</strong> дугаараар тантай холбогдож цагийг баталгаажуулна.
        Яаралтай бол <a href="${telHref(SITE.phone)}" style="color:var(--purple);font-weight:700">${esc(SITE.phone)}</a> дугаарт залгаарай.
        <div class="form__channels">
          <a class="btn btn--outline btn--sm" href="${esc(SITE.messenger)}" target="_blank" rel="noopener">Messenger-ээр мөн бичих</a>
          <button class="btn btn--ghost btn--sm" type="button" data-edit>Шинэ хүсэлт</button>
        </div>`;
      wireEdit();
      const b = $('[data-edit]', ok); if (b) b.addEventListener('click', () => form.reset());
    };

    // Бүтэлгүйтсэн / унтраалттай: хүсэлтийг бэлтгэж, үйлчлүүлэгч өөрөө сувгаар дамжуулна (өмнөх ажиллагаа)
    const showFallback = (d, text, reason) => {
      const enc = encodeURIComponent(text);
      const sms = telHref(SITE.phone).replace('tel:', 'sms:');
      ok.classList.toggle('form__ok--warn', Boolean(reason));
      ok.innerHTML = `<strong>Баярлалаа, ${esc(d.name || 'эрхэм үйлчлүүлэгч')}!</strong><br>
        ${reason ? esc(reason) + ' ' : ''}Хүсэлт тань бэлэн боллоо — доорх сувгуудын аль нэгээр бидэнд дамжуулна уу, зөвлөх тантай холбогдож цагийг баталгаажуулна. Messenger-ээр илгээхдээ текстийг хуулж буулгана уу.
        <div class="form__msg">${esc(text)}</div>
        <div class="form__channels">
          <a class="btn btn--primary btn--sm" href="${esc(SITE.messenger)}" target="_blank" rel="noopener">Messenger-ээр илгээх</a>
          <a class="btn btn--outline btn--sm" href="mailto:${esc(SITE.email)}?subject=${encodeURIComponent('Цаг захиалах хүсэлт')}&body=${enc}">И-мэйлээр илгээх</a>
          <a class="btn btn--outline btn--sm" href="${sms}?&body=${enc}">SMS-ээр илгээх</a>
          <button class="btn btn--ghost btn--sm" type="button" data-copy>Текст хуулах</button>
          <a class="btn btn--ghost btn--sm" href="${telHref(SITE.phone)}">${esc(SITE.phone)} залгах</a>
          <button class="btn btn--ghost btn--sm" type="button" data-edit>← Засварлах</button>
        </div>`;
      $('[data-copy]', ok).addEventListener('click', async (ev) => {
        try { await navigator.clipboard.writeText(text); ev.currentTarget.textContent = 'Хуулагдлаа ✓'; }
        catch (_) { ev.currentTarget.textContent = 'Хуулж чадсангүй'; }
      });
      wireEdit();
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const d = Object.fromEntries(new FormData(form).entries());
      // Backend-тэй ижил хэвшүүлсэн утгаар шалгана (зөвхөн зай, 1 үсэг гэх мэт) — fallback биш талбарын алдаа харуулна
      const nameN = String(d.name || '').replace(/\s+/g, ' ').trim();
      d.name = [String(d.last_name || '').replace(/\s+/g, ' ').trim(), nameN].filter(Boolean).join(' ');
      const phoneDigits = String(d.phone || '').replace(/[^0-9]/g, '');
      if (nameEl) nameEl.setCustomValidity(nameN.length < 2 ? 'Нэрээ дор хаяж 2 тэмдэгтээр бичнэ үү' : d.name.length > 80 ? 'Овог, нэр нийлээд 80 тэмдэгтээс ихгүй байна' : '');
      if (phoneEl) phoneEl.setCustomValidity(phoneDigits.length < 8 ? 'Утасны дугаар дор хаяж 8 оронтой байна' : '');
      if (!form.reportValidity()) return;
      const text = buildText(d);

      // Honeypot: далд талбарыг зөвхөн бот бөглөнө — юу ч бичилгүй "амжилттай" гэж харуулна
      if (d.website) { showSuccess(d); finish(); return; }

      if (SITE.bookingEnabled === false) { showFallback(d, text, ''); finish(); return; }
      setBusy(true);
      // backend.js хойшлон ачаалагддаг (loadBackend): маягтад хүрэхэд эхэлсэн тул ихэнхдээ бэлэн. Admin-ы тохиргоо
      // («захиалга унтраасан» г.м.) уншигдсаны дараа л шийднэ — эс бөгөөс нөөц самбар.
      let backend = null;
      try {
        backend = await withTimeout(loadBackend(), 8000);
        if (backend && backend.ready) await withTimeout(backend.ready, 4000).catch(() => {});
      } catch (_) { backend = null; }
      if (SITE.bookingEnabled === false || !backend || typeof backend.submitBooking !== 'function') {
        setBusy(false); showFallback(d, text, ''); finish(); return;
      }
      const pending = backend.submitBooking({ name: d.name, phone: d.phone, service: d.service, date: d.date, message: d.message });
      try {
        await withTimeout(pending, 12000);
        showSuccess(d);
      } catch (err) {
        showFallback(d, text, 'Автомат бүртгэл түр амжилтгүй боллоо.');
        // Удаан сүлжээнд бичилт 12с-ийн дараа амжилттай болбол fallback-ийг амжилттай панелаар солино (давхар захиалга гарахгүй)
        pending.then(() => {
          if (form.classList.contains('is-sent') && ok.classList.contains('form__ok--warn')) { showSuccess(d); ok.focus({ preventScroll: true }); }
        }, () => {});
      } finally {
        setBusy(false);
      }
      finish();
    });
    // Minimum date = today (local time, not UTC)
    const date = $('input[type="date"]', form);
    if (date) { const n = new Date(); date.min = new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  }

  /* ---------- Footer year ---------- */
  const y = $('#year'); if (y) y.textContent = new Date().getFullYear();
})();
