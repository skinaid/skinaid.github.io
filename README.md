# SkinAid.mn — вэб сайт

Арьсны өвчин, гоо заслын SkinAid эмнэлгийн орчин үеийн нэг хуудаст (single-page) вэб сайт.
Цэвэр HTML + CSS + JavaScript, framework-гүй. Vercel дээр build алхам байхгүй: `node tools/build.mjs`-ийг локал дээр
ажиллуулж гарсан файлуудыг commit хийнэ (доорх «Build» хэсэг).
Backend: **Firebase (Spark үнэгүй багц)** — захиалга Firestore-д хадгалагдаж, `/admin/` удирдлагын хэсгээр Google-ээр нэвтэрч удирдана.

## Файлын бүтэц

```
index.html                    — Үндсэн хуудас (бүх хэсэг)
assets/css/style.css          — Загвар (өнгө, фонт, responsive)
assets/js/main.js             — Цэс, анимаци, үйлчилгээний шүүлтүүр, FAQ, маягт (Firestore + fallback), тохиргоо унших
assets/js/catalog-defaults.js — Үйлчилгээ/ангилал/багцын АНХНЫ утга (сайт + admin + build ашиглана)
assets/js/catalog-render.js   — Үйлчилгээний мөрийн HTML загвар (main.js болон tools/build.mjs хоёулаа ашиглана)
assets/js/home-render.js      — Нүүрний hero + «Зөвлөгөө» картын HTML загвар, norm()/хязгаар (main.js, build, admin ашиглана)
assets/js/firebase-config.js  — Firebase төслийн нийтийн тохиргоо, admin и-мэйлийн жагсаалт (UI-д), reCAPTCHA сайтын түлхүүр
assets/js/app-check.js        — Firebase App Check (reCAPTCHA): сайт + admin хоёулаа Firestore-оос өмнө дуудна
assets/js/booking-record.js   — Онлайн (UB Beauty) захиалгын admin-д харагдах нэр-утасгүй хуулбарын хэлбэр (цэвэр модуль; backend.js бичнэ)
assets/js/backend.js          — Firestore-lite: захиалга бичих, settings/site + settings/catalog (+ нүүрэнд settings/home) унших
                                (main.js `loadBackend()` хэрэглэгчийн эхний үйлдэл, нөөц маягтад хүрэх эсвэл load-аас 8 с-ийн дараа импортлоно —
                                эхэнд БҮҮ ачаал: PageSpeed FCP 6+ с болдог)
assets/js/booking.js          — Онлайн цаг захиалга: UB Beauty вэб сувгийн API (сул цаг → захиалга); доорх «Онлайн цаг захиалга»
assets/js/ubbeauty-config.js  — UB Beauty API хаяг + НИЙТИЙН түлхүүр (pk_live_…). Нууц sk_ түлхүүр хэзээ ч энд биш
admin/                        — Удирдлагын хэсэг: index.html, admin.css, admin.js (эхлэл: нэвтрэлт, #/hash routing),
                                core.js (Firebase, туслах), ui.js (dialog, snackbar+«Буцаах», хадгалаагүй өөрчлөлтийн мөр,
                                алдааны хураангуй, тоолуур), lib.js (цэвэр функц — tools/test/admin-lib.test.mjs),
                                m-bookings|m-settings|m-home|m-catalog|m-pages|m-messenger.js (6 цэс), messenger-lib.js
admin/pages-status.js         — «Эмчилгээний хуудас» цэсийн өгөгдөл (build үүсгэнэ)
admin/home-data.js            — «Нүүр хуудас» цэсийн анхны утга + сайтын зургийн жагсаалт (build үүсгэнэ, эх: content/home.json)
admin/claims.js               — tools/lib/claims.mjs-ийн хуулбар: admin хориотой үгийг анхааруулна (build үүсгэнэ)
firestore.rules               — Firestore аюулгүй байдлын дүрэм (console-д нийтэлсэнтэй ижил байлгана)
api/                          — Vercel Functions: messenger.js (Meta webhook), cron/daily.js, _lib/ (туслах код) — «Messenger AI»;
                                admin-video.js (нүүрний бичлэг оруулах зөвшөөрөл — «Бичлэг шууд оруулах»)
assets/vendor/                — Гуравдагч талын сан (өөрчлөөгүй хуулбар): mediabunny.js (admin-ий бичлэг жижигрүүлэгч) + NOTICE.md
admin/video-upload.js, video-rules.js — Нүүрний бичлэг шууд оруулах (жижигрүүлэх, илгээх) ба түүний дүрэм, мэдэгдлийн текст
package.json, package-lock.json — ЗӨВХӨН api/-ийн хамаарал (`@vercel/blob` г.м.; сайтын build хамааралгүй; build script БҮҮ нэм — статик output өөрчлөгдөнө)
tools/evals/messenger.jsonl   — Messenger AI-ийн eval кейс (138 зохиомол; offline: tools/test/messenger-policy.test.mjs; бодит Claude: admin «Eval», tools/evals/messenger-live.mjs)
firebase.json, .firebaserc    — Firebase CLI хэрэглэх үед (заавал биш)
assets/img/                   — Лого (logo.png, logo-white.png), favicon, og-image; өөрийн зургуудаа энд хийнэ
tools/build.mjs (+ tools/lib) — Build: header/footer, JSON-LD, статик жагсаалт, эмчилгээний хуудсууд, asset хувилбар,
                                sitemap, redirect; --check шалгалт, --preview ноорог
tools/preview.mjs             — Ноорог харах локал сервер (127.0.0.1:8766)
tools/ub-mock-server.mjs      — UB Beauty API-ийн локал хуурамч сервер (зөвхөн хөгжүүлэлтэд)
tools/test/                   — npm test (= node --test --import ./tools/test/_no-network.mjs 'tools/test/*.test.mjs')
tools/leak-scan.mjs           — pre-push: push хийх commit бүрийн content/pages-д ноорогийн тэмдэглэл үлдсэн эсэх
emchilgee/                    — Эмчилгээний хуудсууд ба hub (build үүсгэнэ — гараар бүү засаарай)
content/site.mjs              — Эмнэлгийн баталгаатай мэдээлэл (NAP, JSON-LD), байнгын хуудсууд, footer
content/home.json             — Нүүрний hero + «Зөвлөгөө» картуудын СТАТИК хувилбар (= Firestore settings/home-ийн бүтэц)
content/pipeline.mjs          — 14 эмчилгээний хуудасны төлөвлөгөө (түлхүүр үг, долоо хоног, үйлчилгээ, хуучин URL)
content/pages/*.mjs           — ЗӨВХӨН эмчийн баталсан эмчилгээний хуудас (repo нийтэд нээлттэй!)
content/doctors.mjs           — Хянагч эмч нар (нэр, цол, нэр гаргах зөвшөөрлийн огноо)
content/hub.mjs               — /emchilgee жагсаалтын текст
content/static-pages.mjs      — /holboo-barih (холбоо барих), /une (үнэ) хуудсын текст — эмчийн хяналт шаардахгүй
holboo-barih/, une/           — Тэр хоёр хуудас (build үүсгэнэ — гараар бүү засаарай)
deployment/                   — Vercel-ийн build (build.mjs: Firestore-ийн мэдээллийг статик HTML-д шингээх «bake»),
                                price-list.mjs (/une-ийн хүснэгт), hub-list.mjs (/emchilgee-ийн ангилал, мөрүүд),
                                offers.mjs (JSON-LD үнэ), public-files.mjs (хуулагдах файлууд)
content/drafts/, content/_work/ — Ноорог, судалгаа (.gitignore — commit хийхгүй)
content/lastmod.json          — Хуудас бүрийн агуулга өөрчлөгдсөн огноо (build бичнэ, sitemap-ийн lastmod)
```

## Локал дээр үзэх

```bash
python3 -m http.server 8765
```
Дараа нь браузерт http://localhost:8765 нээнэ.

## Build (`tools/build.mjs`) — push хийхээс өмнө заавал

HTML, JS, CSS, зураг, `catalog-defaults.js` эсвэл `content/site.mjs`-ийг зассан бол:

```bash
node tools/build.mjs          # шинэчилнэ
node tools/build.mjs --check  # юу ч бичихгүй; хуучирсан эсвэл SEO алдаатай бол exit 1
```

Шинэ компьютер/clone дээр нэг удаа: `git config core.hooksPath .githooks` — ингэснээр `git push` бүрийн өмнө
`.githooks/pre-push` нь `--check`-ийг ажиллуулж, хуучирсан build-ийг push хийлгэхгүй (`/assets` нэг жилийн cache-тэй тул
build мартвал хэрэглэгчид хуучин JS/CSS-ээ жилээр ашиглана).

Build юу хийдэг вэ:
- `index.html` дахь `<!-- build:jsonld -->`, `treat-chips`, `treat-list`, `pages-index`, `site-header`, `site-footer` хэсгүүдийг
  дүүргэнэ (бүх 50 үйлчилгээ статик HTML — Google JS-гүйгээр харна). Header/footer-ийн эх нь `tools/lib/layout.mjs`
  (нүүр, privacy, эмчилгээний хуудас бүгд ижил). **Эдгээр хэсгийг болон `emchilgee/**`-г гараар бүү засаарай.**
- `content/pages/`-ийн баталсан хуудсуудаас `emchilgee/<slug>/index.html`, hub `emchilgee/index.html`, `admin/pages-status.js`,
  нүүрний мөр/карт/footer-ийн холбоос, хуучин Wix URL-ийн 308 redirect (`vercel.json`)-ийг үүсгэнэ.
- `/assets/...` холбоос бүр болон JS module-ийн import-д агуулгын hash (`?v=8тэмдэгт`) тавина → `vercel.json` дахь `/assets/*` нэг жилийн `immutable` cache аюулгүй. `?v=`-г гараар өөрчлөх шаардлагагүй.
- `content/site.mjs` `corePages`-ийн `render`-тэй хуудсуудыг (`/holboo-barih`, `/une`) `content/static-pages.mjs`-ийн текстээс
  бүхлээр нь үүсгэнэ. `/holboo-barih`-ийн хаяг, утас, цаг, газрын зураг — `content/site.mjs`-ээс. `/une`-ийн хүснэгт —
  `catalog-defaults.js`-ээс (нэр, хугацаа, үнэ; тайлбаргүй); production deploy дээр `deployment/build.mjs` түүнийг Firestore
  `settings/catalog`-оор (нуусан үйлчилгээгүй) дахин зурна — admin-д үнэ өөрчилбөл дараагийн deploy-оор (өдөр бүр) шинэчлэгдэнэ.
  **Шинэ хавтастай хуудас нэмбэл `deployment/public-files.mjs`-д заавал нэмнэ** (эс тэгвээс production дээр 404; `--check` шалгана).
- Hub (`/emchilgee`)-ийн «Ангилал» жагсаалт, ангилал бүрийн мөрүүдийг `deployment/hub-list.mjs` зурна (мөрийн загвар —
  `catalog-render.js`, бүлэглэлт — `/une`-тэй ижил `catalogGroups`). Production deploy дээр `deployment/build.mjs` `#hubList`-ийг
  Firestore `settings/catalog`-ийн харагдах үйлчилгээгээр дахин зурна: admin → «Каталог»-д нуусан үйлчилгээ, мөргүй болсон
  ангилал hub дээр гарахгүй; ангиллын чиглүүлэх текст (`content/hub.mjs`), нийтлэгдсэн хуудасны карт хэвээр. Мөр, ангиллын
  гарчиг admin-ий «Сайтын текст»-ийн талбар биш (`site-content.js` `skip`) — «Каталог»-оос л өөрчилнө.
- `sitemap.xml`-ийг `content/site.mjs`-ийн хуудсын жагсаалтаас, `lastmod`-ийг агуулга өөрчлөгдсөн огноогоор бичнэ.
- Шалгалт: title/description урт ба давхардал, canonical, h1 = 1, JSON-LD зөв (дотроо `<`-гүй), build тэмдэглэгээ нэг удаа,
  дотоод холбоос (href/src/srcset) git-д яг ийм бичлэгээр байгаа файлтай/redirect руу заагаагүй/ташуугүй, asset бүр
  (og:image, JSON-LD зураг ч) хувилбартай, багцын картын үнэ = `catalog-defaults.js`, sitemap = хуудсын жагсаалт.
- Шинэ зураг/файл нэмбэл эхлээд `git add` хийнэ (build нь git-д бүртгэлгүй эсвэл том/жижиг үсэг зөрүүтэй asset-д алдаа өгнө —
  Vercel үсгийн хэмжээ ялгадаг). Root `index.html`-ээс бусад HTML-д зөвхөн `/`-ээр эхэлсэн зам бичнэ (`/privacy` гэх мэт
  ташуугүй URL дээр харьцангуй зам буруу задарна).

Тэмдэглэл: Нүүр хуудас дээр Firestore-ийн `settings/catalog` (admin → Үйлчилгээ / Багц) статик жагсаалтыг хэрэглэгчийн хөтөч дээр дахин зурна. Google статик (catalog-defaults.js) хувилбарыг харна — тиймээс тайлбар засахдаа хоёуланд нь засна (admin-ыг Google-д автоматаар хүргэх синк нь SEO төлөвлөгөөний 7-р үе шат).

**Нүүрний hero ба «Зөвлөгөө» картууд** (admin → Нүүр хуудас). Статик HTML-ийг `content/home.json`-оос build бичнэ
(`<!-- build:home-hero -->`, `<!-- build:home-posts -->`); admin Firestore `settings/home`-д хадгалбал `main.js` зочны
хөтөч дээр ЗӨВХӨН ялгаатай хэсгийг сольж давхарлана (ижил бол DOM-д хүрэхгүй). Google, JS-гүй хөтөч, Firestore унасан үед
статик хувилбар харагдана. Admin-ий өөрчлөлтийг Google-д хүргэх (7-р үе шатны синк хүртэл): admin → «Хөгжүүлэгчид илгээх
JSON хуулах» → `content/home.json`-д тавих → `node tools/build.mjs` → commit. `content/home.json` өөрчлөгдөхөд index.html-ийн
`data-home-rev` шинэчлэгдэж, түүнээс өмнө admin-д хадгалсан хувилбарыг сайт давхарлахаа болино (repo ялна; admin дахин
хадгалбал буцна). Build `content/home.json`-ийг `tools/lib/home.mjs`-ээр шалгана: хэвшсэн (`norm()`-той ижил,
updatedAt/updatedBy-гүй), дор хаяж 1 харагдах карт, дотоод холбоос байгаа хуудас руу, зураг git-д, хориотой үггүй
(`HOME_CLAIMS_ALLOW`).

## Эмчилгээний хуудас нийтлэх (эмчийн хяналттай)

Эрүүл мэндийн хуудас **эмч хянаж, нэрээ гаргахыг зөвшөөрсний дараа л** нийтлэгдэнэ. Repo нийтэд нээлттэй тул ноорог commit хийхгүй.

1. Ноорог: `content/drafts/<slug>.mjs` (бүтэц: `tools/lib/content.mjs`; жишээ: `tools/test/content.test.mjs`). Эмчээр батлуулах
   зүйлийг текстэд `[[эмч: асуулт]]` гэж тэмдэглэнэ. Үнэ бичихгүй — `catalog-defaults.js`-ээс автоматаар орно.
2. `node tools/build.mjs --preview && node tools/preview.mjs` → http://127.0.0.1:8766/emchilgee/<slug> («НООРОГ» тууз, асуудлын жагсаалт).
3. Эмчид Google Doc-оор хянуулна: `node tools/review-doc.mjs <slug>` нь `content/_work/<slug>/review-doc.html`-ийг (шалгах хүснэгт,
   эсрэг заалт, асуулт, бүтэн текст, зөвшөөрлийн хэсэг) `content/_work/<slug>/claims.json`-оос үүсгэнэ — Google Drive-д Doc болгон оруулна. Засварыг ноорогт оруулаад preview-ийн туузан дээрх
   «Хувилбар» (hash)-ийг эмчээр «Зөвшөөрөв» гэж батлуулна.
4. `content/doctors.mjs`-д эмчийн цол, `consent: { date, scope: ['reviewer'] }`-ийг бичнэ (бичгээр авсан зөвшөөрөл Drive-д).
5. Ноорогийг `content/pages/<slug>.mjs` руу зөөж `status: 'published'`, `lastReviewed`, `review: { hash, by: '<reviewer>' }`
   бөглөнө. Толгойн тайлбарыг (// НООРОГ …, content/_work г.м.) устгаж, хүсвэл `// Эмч баталсан: <нэр>, <огноо>` гэсэн нэг мөр
   үлдээнэ (build шалгана). `[[эмч: …]]` тэмдэг үлдэхгүй. Хуучин Wix URL-ыг `content/pipeline.mjs`-ийн `legacy`-д бичнэ (хуудасны
   `legacy`-тай нэгтгэгдэнэ). Дараа нь `node tools/build.mjs`, `git add -A`, commit, push.
6. Батлагдсаны дараа текстийг засвал hash зөрж build алдаа өгнө — эмчээр дахин хянуулна (санамсаргүй засвар live хуудсыг
   эвдэхгүй: build алдаатай хуудасны HTML-ийг хөндөхгүй). Хуудсыг буцаахад `content/pages/<slug>.mjs`-ийг устгаад build хийнэ.

Шалгалт (`tools/lib/content.mjs`, `claims.mjs`, `check.mjs`): хэсэг бүр бөглөгдсөн, FAQ 3–10, эх сурвалж ≥ 2 (https), 500+ үг,
хориотой мэдэгдэлгүй (хамгийн, шилдэг, баталгаатай, 100%, өвдөлтгүй, аюулгүй, гаж нөлөөгүй, бүрмөсөн …), текстэд үнэгүй,
дэд хуудсанд Firebase/reCAPTCHA ачаалахгүй, breadcrumb = JSON-LD, хянагч эмч ба огноо харагдана, үнэлгээ/цаг/geo markup-гүй.
admin → «Эмчилгээний хуудас» цэс төлөв, хуваарь, үнийн зөрүүг харуулна (зөвхөн харах).

## Засварлах зүйлс

1. **Зураг** — `assets/img/photos/` дотор эмнэлгийн өөрийн зургуудыг ("Skinaid - Маркетинг" хавтаснаас) вэбд тохируулан
   жижигрүүлж хийсэн. Солихдоо ижил нэрээр, ижил харьцаатай (hero 4:4.6, карт 4:3, blog 16:10) зураг хийнэ.
6. **Урамшууллын хэсэг** — `index.html` дахь `<section id="promo">` нь Шинэ жилийн 5 багц + FACETEM S 10% (улирлын).
   Хугацаа дууссаны дараа тус section-ийг бүхэлд нь, мөн цэсний `#promo` холбоосуудыг (3 газар) устгана.
2. **Ажлын цаг, утас, и-мэйл** — `/admin/` → Тохиргоо хэсэгт бичнэ (код засах шаардлагагүй). Хоосон бол HTML дахь текст харагдана.
   **Ажлын цаг өөрчлөгдвөл** `content/site.mjs`-ийн `openingHours` (Google-д өгөх JSON-LD) + `hoursText`, мөн `index.html`-ийн
   `data-site="hours"` мөрийг хамт шинэчилнэ — `build --check` хоёрыг тулгана. Admin-ы текст JSON-LD-г өөрчилдөггүй.
3. **Үйлчилгээний жагсаалт, үнэ, багц** — `/admin/` → Үйлчилгээ / Багц хэсэгт засна. Анхны утга `assets/js/catalog-defaults.js`-д;
   Firestore-д хадгалсны дараа сайт тэндхийг уншина (сайт нэг нээлтэд 2 л read хийнэ). **Үнэ, хугацаа = UB Beauty** — доорх
   «Үйлчилгээний үнэ, хугацаа = UB Beauty».
4. **Цаг захиалах** — үндсэн нь онлайн цаг захиалга (UB Beauty, доорх «Онлайн цаг захиалга»): үйлчлүүлэгч бодит сул цагаас
   сонгож захиалах ба захиалга эмнэлгийн UB Beauty календарьт шууд орно. UB Beauty-ийн API ажиллахгүй (сүлжээ, серверийн
   алдаа, суваг түр зогссон) эсвэл `ubbeauty-config.js`-д түлхүүр хоосон бол хуучин «хүсэлт илгээх» маягт (`#bookForm`)
   нөөц болж гарна: хүсэлт Firestore `bookings`-д бичигдэж, `/admin/` → Захиалга хэсэгт бодит цагт харагдана.
   Firestore ч ажиллахгүй (CDN блок, offline, квот дууссан) эсвэл admin-аас "Онлайн захиалга" модулийг унтраасан үед
   уг маягт хүсэлтийг бэлтгээд Messenger / и-мэйл / SMS / утас сувгаар дамжуулах товчнууд харуулна. Admin-ийн тэр
   тохиргоо зөвхөн нөөц маягтад хамаарна — онлайн захиалгыг түр зогсоох бол UB Beauty OS → Холболт → Вэб суваг.
   **Онлайн захиалга admin-д:** захиалга UB Beauty-д үүсмэгц `booking.js` (`recordCopy`) нэр-утасгүй хуулбарыг
   (`bookings/ub_<UB дугаар>`: үйлчилгээ, огноо, цаг, мэргэжилтэн — `booking-record.js`) Firestore-д үлдээнэ; амжилтгүй бол
   чимээгүй (захиалгын урсгал, төлбөрт нөлөөлөхгүй). `/admin/` → Захиалга тэр мөрийг «Онлайн» гэж харуулж, төлөв, төлбөр,
   нэр, утсыг `POST /api/admin-bookings`-ээр (Firebase ID token; `api/_lib/admin-bookings-api.js`, `ub-booking-reader.js` —
   Vercel-ийн `UBBEAUTY_SECRET_KEY`) UB Beauty-ээс тухайн мөчид уншина: хадгалахгүй, зөвхөн харуулна. Жагсаалт бүрэн биш
   байж болно (хөтөч бичиж чадаагүй, дүрэм нийтлэхээс өмнөх захиалга) — эх сурвалж = UB Beauty OS → Ирсэн захиалгууд.
   Цаг өөрчлөх, цуцлах мөн OS-д; admin-аас «Жагсаалтаас хасах» нь зөвхөн хуулбарыг устгана.
5. **Өнгө, фонт** — `style.css` дээд хэсгийн `:root` хувьсагчид (`--purple: #654186` брэндийн ягаан).
   Фонт (Manrope, Montserrat) Google Fonts-оос асинхрон (`media="print" onload`) ачаалагдана. ⚠ Өөрийн домэйноос
   ачаалах туршилт (2026-11-24/25, PR #8–#10: preload, local() size-adjust fallback, асинхрон fonts.css) гурван хэлбэрээрээ
   PageSpeed-ийн гар утасны гүйцэтгэлийг 96 → 55–61 (FCP 1.0 → 6.3–6.7 с) болгосон тул буцаав (PR #11). Фонт солихоосоо
   өмнө PageSpeed-ээр хэмж.

## Онлайн цаг захиалга (UB Beauty вэб суваг)

`#contact` хэсгийн «Цаг захиалах» = `assets/js/booking.js`. Урсгал: үйлчилгээ (`GET /services`) → тэр үйлчилгээг хийдэг
мэргэжилтэн (`GET /doctors?service_id=`, доорх «Үйлчилгээ ↔ мэргэжилтэн») → 2 долоо хоногийн хуанли (`/availability`,
`/clinic`-ийн `horizon_days`-ээр хязгаарлана) → сул цаг → нэр, утас (8 оронтой гар утас), тэмдэглэл (≤ 300) →
`POST /bookings`. API-г хуудас ачаалахад биш, захиалгын хэсэг ойртох эсвэл `#contact` холбоос дарах үед л дуудна.
API баримт: UB Beauty репо `docs/API-WEB-CHANNEL.md`.

**Үйлчилгээ ↔ мэргэжилтэн.** Хэн аль үйлчилгээг хийхийг **UB Beauty OS → Тохиргоо → Үйлчилгээ → Үзүүлэх ажилтан**
(`os.ubbeauty.mn/clinic/services/staff`)-д тохируулна — хадгалмагц сайт шууд мөрдөнө (код, deploy хэрэггүй). Сайт
үйлчилгээ сонгох бүрд `GET /doctors?service_id=` дуудаж (нэг зочлолтод кэшлэнэ), дүрэм нь `assets/js/booking-staff.js`
(цэвэр модуль, `tools/test/booking-staff.test.mjs`):
- **Тохируулсан** үйлчилгээ → яг тэр хүмүүс (OS-д ресепшн сонгосон бол ч; гэхдээ захиалга авдаг БҮХ ажилтныг сонгосон
  бол тохируулаагүйтэй ялгагдахгүй тул ресепшн, менежер нуугдана). Шошго үүргээс: бүгд эмч → «Эмч», бүгд гоо
  засалч → «Гоо засалч», холимог → «Мэргэжилтэн» (баримт, хураангуйд ч). Ганц хүн → автоматаар («Энэ үйлчилгээг … хийнэ»),
  олон → «Сул цагтай эмч/гоо засалч/…» (ЗӨВХӨН энэ жагсаалтын сул цагийг нэгтгэнэ) + нэрс. Хэн ч үгүй → утас, Messenger.
- **Тохируулаагүй** үйлчилгээ = API захиалга авдаг бүх ажилтныг буцаана (ялгах туг байхгүй тул шүүлтгүй `/doctors`-той
  тулгаж таньна) → өмнөх түр дүрэм: ресепшн, менежерийг нууж, «Аль нь ч болно»-д эмч → гоо засалч → массаж → сувилагч.
  ⚠ Ийм үйлчилгээг гоо засалчийнх байсан ч эмч дээр захиалж болно — бүх үйлчилгээг OS-д тохируулах нь зөв шийдэл.
- Өөр үйлчилгээ рүү шилжихэд үйлчлүүлэгчийн ӨӨРӨӨ сонгосон хүн шинэ үйлчилгээг бас хийдэг бол хадгалагдана.
- `DOCTOR_UNAVAILABLE` (зочлолтын явцад OS-ийн тохиргоо өөрчлөгдсөн, эсвэл ажилтан идэвхгүй/захиалга авахгүй болсон):
  сул цаг ачаалах эсвэл илгээх үед жагсаалтыг (шүүлтгүй `/doctors`-ийн хамт) нэг удаа шинэчилж, хасагдсан хүний нэрээр
  мэдэгдэнэ. Mock: `/__mock?staff=<service_id>:<doctor_id,…>` (хоосон = тохиргоог арилгах), `/__mock?unbook=<doctor_id>`
  (захиалга авахаа больсон; `rebook=` буцаана), mock-д «AHA 70% Химийн гуужуулалт» → 2 эмч, «Үрэвсэлт батганы нэг удаагийн эмчилгээ» → 2 гоо засалч,
  «Карбокситой нүүрний массаж» → 1 гоо засалч.

| Зүйл | Утга |
|---|---|
| API | `https://www.ubbeauty.mn/api/v1/web` (`ubbeauty-config.js` → `API_BASE`) |
| Түлхүүр | **Нийтийн** `pk_live_…` (`ubbeauty-config.js` → `PUBLISHABLE_KEY`), `X-Api-Key` толгойд. Хоосон бол онлайн захиалга унтарч нөөц маягт ажиллана. Нууц `sk_live_…` түлхүүрийг сайтад, git-д ХЭЗЭЭ Ч бүү тавь |
| Түлхүүр үүсгэх | os.ubbeauty.mn → Холболт → Вэб суваг → Түлхүүр (нийтийн). Зөвхөн нэг удаа харагдана |
| Зөвшөөрсөн домэйн | OS → Вэб суваг → «Зөвшөөрсөн домэйн»: `https://www.skinaid.mn` (яг энэ, ташуугүй). Зөвхөн https; localhost/wildcard хориотой. Бүртгэлгүй домэйноос хөтөч «network error» авч нөөц маягт гарна |
| Горим | OS → Вэб суваг: «Шууд батлах» (захиалга `confirmed`) эсвэл «Ресепшн батална» (`pending_confirmation` — сайт «Хүсэлтийг хүлээн авлаа» гэж харуулж, товч «Хүсэлт илгээх» болно) |
| Түр зогсоох | OS → Вэб суваг → зогсоох (сайт автоматаар нөөц маягт руу шилжинэ, код өөрчлөхгүй) |
| Давхардал | Илгээх бүрт шинэ `Idempotency-Key`; сүлжээ тасарч дахин илгээхэд (ижил агуулга) ижил түлхүүр → давхар захиалга үүсэхгүй |
| Хязгаар | Нэг IP-ээс минутад 60 уншилт (үйлчилгээ солих бүрд 1 + «Аль нь ч болно»-д хүн бүрт 1), өдөрт 10 захиалга; бүх сайтад (нэг түлхүүр) цагт 20 захиалга; нэг утсанд идэвхтэй захиалга ≤ 3 |

**Түлхүүр солих.** OS-д шинэ нийтийн түлхүүр үүсгэх → `ubbeauty-config.js`-д солих → `node tools/build.mjs` → push →
сайт шинэчлэгдсэний дараа OS-оос хуучныг «Хүчингүй болгох».

**Төлбөрөөр баталгаажих (QPay).** OS → Холболт → Вэб суваг-д «Төлбөрөөр баталгаажуулах (QPay)» горим (+ Холболт → QPay-д
мерчант креденшил) сонгосон бол `/clinic` → `new_booking_status: "pending_payment"`, `prepay: { amount, hold_min, ready }`.
`booking.js`: «Төлбөр төлж захиалах» → `POST /bookings` → `payment` (QR зураг, утсанд банкны аппын товч, QPay богино
холбоос, 15 минутын тоолуур) → `GET /bookings/{id}` 4 сек тутам (зөвхөн DB), `POST /bookings/{id}/payment/check` товч
дээр + 30 сек тутам (QPay-ээс бодит шалгалт, захиалга бүрт ≤ 6/мин) → `confirmed` = «Төлбөр төлөгдөж… баталгаажлаа»;
hold дуусвал «хугацаа дууслаа» + «Дахин захиалах». Хуудас дахин ачаалагдвал (банкны аппаас буцахад) `sessionStorage`
(`skinaid:ub-pay`)-оос үргэлжилнэ. `prepay.ready: false` эсвэл `PAYMENT_UNAVAILABLE` → нөөц маягт. Mock:
`/__mock?mode=prepay&hold_sec=30` → захиалга; `/__mock?pay=<id>` төлсөн болгоно, `?expire=<id>` hold дуусгана; утас
`99000007` = 2 дахь «Төлбөр шалгах»-д төлөгдөнө.

**Үнийг нуусан үйлчилгээ.** Эмнэлэг UB Beauty OS → Тохиргоо → Үйлчилгээ-д «Үнийг нийтэд харуулах»-ыг унтраасан бол
`/services` тэр үйлчилгээг `price: null, price_hidden: true`-тай өгнө (UB Beauty docs/API-WEB-CHANNEL.md §2.1б).
`booking.js` түүнийг хасахгүй — «нэр · хугацаа» хэлбэрээр (үнэгүй) харуулж, prepay-д «Төлөх дүн төлбөрийн алхамд
харагдана» гэнэ; дүн зөвхөн төлбөрийн самбарт (`payment.amount`). Mock: «REJURAN Healer 2 мл» (нуусан, ₮750,000).

**Preview дээр бодит туршилт.** Vercel preview хаяг (`https://…vercel.app`) нь «Зөвшөөрсөн домэйн»-д байхгүй тул тэнд нөөц
маягт гарна. Бодит туршихдаа тэр ЯГ хаягийг OS-д түр нэмж, туршаад (захиалга SkinAid-ийн ЖИНХЭНЭ календарьт орно —
ресепшнээс цуцална) хаягийг хасна.

**Локал хөгжүүлэлт.** Жинхэнэ API localhost-оос ажиллахгүй. Хуурамч сервер:

```bash
node tools/ub-mock-server.mjs
```
Хөтчийн console-д (http://localhost:8765): `localStorage.setItem('skinaid:ub-api', 'http://127.0.0.1:8787')` → дахин ачаална.
Болих: `localStorage.removeItem('skinaid:ub-api')`. Горим (`request`, `paused`, нэр нуух) болон алдааны туршилтын утасны
дугааруудыг (`99000001` = SLOT_TAKEN, `99000003` = хариу тасрах г.м.) `tools/ub-mock-server.mjs`-ийн эхэнд бичсэн.
Нөөц маягтыг локалаас бүү илгээ — жинхэнэ Firestore-д бичигдэнэ.

### Үйлчилгээний үнэ, хугацаа = UB Beauty (2026-11-27)

Үнэ, хугацааны **цорын ганц эх = UB Beauty** (os.ubbeauty.mn → Тохиргоо → Үйлчилгээ) — нэг мэдээллийг хоёр газар засаж
зөрүүлэхгүйн тулд. **2026-11-27-ноос сайтын «Онцлох эмчилгээ» = UB Beauty-ийн жагсаалтын ТОЛЬ** (эзэмшигч): мөр бүр UB Beauty-ийн
НЭГ үйлчилгээ (`UB_LINKS` 1:1, 74), нэр, ангилал (UB-ийн «01.»…«11.» → `UB_CATS`), тайлбар, хугацаа, үнэ, дараалал UB-ээс.
UB Beauty-д шинэ үйлчилгээ нэмбэл синк `ub-<uuid-ийн эхний 8>` id-тай мөр болгон автоматаар нэмнэ; UB-д байхгүй хуучин
мөрийг (`RETIRED_IDS`: REJURAN, Exo one, Загасан тарилга PDRN, Япон гиалурон, IPL ×2, Нөсөө лазер, Эссенциале, RF хүйтэн массаж)
хасна. Хуучин id-ууд хадгалагдсан (exam-1, acne-2 …) — `content/pipeline.mjs`-ийн хуудсууд тэдгээрийг заадаг; нэгтгэсэн мөрүүдийг
(acne-2, laser-1 …) хуваахад нэмэгдсэн id-ууд хуудасных нь `catalogIds`-д орсон.

| Талбар | Эх |
|---|---|
| Үнэ, хугацаа | UB Beauty — admin дээр түгжээтэй («UB Beauty» тэмдэг). Үнэ UB Beauty-д «Үнийг нийтэд харуулах» асаалттай үед л гарна; олон үйлчилгээтэй мөрөнд хамгийн бага үнэ «₮44,000-с», аль нэг нь нуусан бол үнэгүй |
| Харагдах эсэх | UB Beauty-д холбоотой бүх үйлчилгээ идэвхгүй/захиалж болохгүй болбол сайтаас автоматаар нуугдана («UB Beauty-д идэвхгүй»); буцаж идэвхжвэл гарна. Сайтын «Нуух» сонголт (`hiddenSite`) тусдаа хадгалагдана |
| Тайлбар (2026-11-27) | Ганц үйлчилгээтэй мөр = UB Beauty-ийн тайлбар (`ubD`, admin дээр түгжээтэй); UB-д тайлбаргүй бол сайтынх (засагдана), UB тайлбараа арилгавал хоосон |
| Хувилбарууд (`v`) | 2026-11-27-ноос ашиглагдахгүй (бүх мөр 1:1); код хэвээр. Олон үйлчилгээтэй мөр (жишээ: Батганы багц 1/2, Diode лазер 16 бүс): сайт «N сонголт — үнэ, тайлбар» дэлгэж хувилбар бүрийн нэр · хугацаа · үнэ · тайлбарыг харуулна (`catalog-render.js` multiRow = `<div>` карт); Messenger бот хувилбар бүрийн үнийг мэднэ. Мөрийн тайлбар (бүлгийн товч) сайтынх |
| Нэр, ангилал, дараалал (2026-11-27) | UB Beauty (толь) — admin дээр түгжээтэй. «Сайтаас нуух» л сайтынх |

**Шинэчлэл.** (1) Admin «Үйлчилгээ / Багц» нээх бүрт UB Beauty-г (нийтийн `pk_` түлхүүрээр) татаж, өөрчлөлт байвал
«Хадгалах» дарж оруулна; «UB Beauty-гээс шинэчлэх» товч өөр засваргүй үед шууд хадгална. (2) Өдөр бүр УБ 04:00-д cron
(`api/_lib/ub-catalog-sync.js`) Firestore-ийг шинэчилнэ — 04:17-ийн content-refresh build статик HTML-д оруулна. Messenger бот
`settings/catalog`-оос уншдаг тул шинэчлэлийн дараа шинэ утгыг авна.

**Хамгаалалт.** UB Beauty-ийн жагсаалтад холбоотой id-ийн 50%-иас бага нь ирвэл (түлхүүр буруу, API алдаа) шинэчлэхгүй — сайт
сүүлд хадгалсан утгаараа үлдэнэ. Сервер баримтын `updateTime`-аар бичнэ (admin зэрэг хадгалсан бол дарж бичихгүй).

**Эзэмшигчийн алхам (cron-д, нэг удаа):** os.ubbeauty.mn → Холболт → Вэб суваг → «Түлхүүр үүсгэх» (төрөл: **нууц**) →
Vercel → Settings → Environment Variables → `UBBEAUTY_SECRET_KEY` = `sk_live_…` (Production). Нууц түлхүүрийг git, сайтын файлд
ХЭЗЭЭ Ч бүү тавь. Тавиагүй бол cron энэ алхмыг алгасна (`ubCatalog: "skipped:no_key"`), admin-ийн шинэчлэл ажилласаар.

**Шинэ үйлчилгээ.** UB Beauty-д нэмэхэд л хангалттай — admin нээхэд эсвэл шөнийн cron-оор сайтад гарна (`ub-xxxxxxxx` id).
Тогтвортой нэр бүхий id хэрэгтэй бол (эмчилгээний хуудас заах) `UB_LINKS`-д нэмж `catalog-defaults.js`-ийг шинэчилнэ → тест.

## Firebase backend

| Зүйл | Утга |
|---|---|
| Төсөл | `skinaid-mn` (Firebase console → SkinAid), Spark үнэгүй багц — **Blaze/billing асаахгүй** |
| Firestore | `(default)`, Standard edition, `asia-northeast1` (Tokyo), production mode |
| Authentication | Google provider; Authorized domains: `localhost`, `skinaid.github.io` (skinaid.mn домэйн холбосны дараа түүнийг мөн нэмнэ) |
| Admin эрх | `firestore.rules` → `isAdmin()` жагсаалт + `assets/js/firebase-config.js` → `ADMIN_EMAILS` (UI). Одоо: hello@skinaid.mn, info@skinaid.mn |
| App Check | reCAPTCHA (score-based v3, «Fraud Defense / reCAPTCHA Enterprise» provider, Essentials үнэгүй багц) — Firestore-д **Enforce асаалттай**; доорх «App Check» хэсэг |
| Удирдлага | https://skinaid.github.io/admin/ — Google-ээр нэвтэрнэ (нууц үг байхгүй) |

### Admin → «Нүүр хуудас» засварлагч

Тусдаа «Мэдээлэл засах» цэс 2026-11-27-нд хасагдсан: засварлагч одоо зөвхөн «Нүүр хуудас» цэсэнд, зөвхөн нүүр хуудсыг засна.
Нууцлалын бодлого, эмчилгээний жагсаалт, 404 хуудас болон «Эмчээр хянуулах ноорог»-ийг admin-аас засахгүй
(өмнө хадгалсан `public_content/{page}` засвар сайтад хэвээр үйлчилнэ; `clinical_drafts` баримтууд устаагүй).

Дэлгэц хоёр хэсэгтэй (`admin/m-content.js`): зүүн талд нүүр хуудасны хэсгүүд (нэг удаад нэг нь нээлттэй) ба талбарууд,
баруун талд сайтын **шууд харагдац** (утас / компьютер). Талбарт бичих бүрд харагдац шинэчлэгдэнэ, талбарт фокуслахад
харагдац дээр тэр элемент тодорно, харагдац дээрх бичвэр/зураг дээр дарахад засах талбар нь нээгдэнэ.
«Сайт дээрх бичвэрээр хайх» талбар нь сайт дээр харагдаж буй үгээр талбарыг олно.
Зураг: жижиг зураг дээр дарж файл сонгох эсвэл чирж оруулна (автоматаар шахаж `content_images`-д хадгална);
сайтын сангийн зам эсвэл HTTPS холбоосыг «Сангаас сонгох эсвэл холбоос оруулах» дотроос оруулна.
Холбоос, зургийн тайлбар, дараалал зэрэг нь талбар бүрийн «Нэмэлт» дотор. «Анхны утга» товч статик утгыг сэргээнэ.
Анхдагч бичлэгүүд: `content/videos.mjs` (сайтад статикаар, build → `index.html`). Файлууд `assets/video/<нэр>.mp4` (540×960, H.264 ≈0.8 Мбит/с, AAC 96 кбит/с)
+ ижил нэртэй `.jpg` нүүр зураг — хоёулаа заавал (build шалгана). Эх нь «Skinaid - Маркетинг» фолдер; HIFU бичлэг оруулахгүй.
Админд бичлэгийг шууд оруулна (доорх «Бичлэг шууд оруулах») эсвэл YouTube холбоос нэмнэ; Firestore-д жагсаалт хадгалаагүй бол анхдагч жагсаалт харагдана.
Зураг солих: «Нүүр хуудас» засварлагчид зургийн жижиг зураг эсвэл «Сангаас сонгох» дээр дарахад сангийн цонх (`image-upload.js` → `openPhotoPicker`) нээгдэж, дарж сонгоно; цонхонд хайлт ба «Компьютер / утаснаас оруулах» бий.
Зургийн сан (`assets/img/photos/lib-*.jpg`, 1600px, EXIF-гүй) — эмнэлгийн маркетингийн зургууд, admin-ий зураг сонголтод гарна.
Бичлэг: «Видео бичлэг» хэсэгт «Бичлэг оруулах» товчоор утас / компьютерээс шууд оруулна, эсвэл «Холбоосоор нэмэх (YouTube)»-ээр
YouTube-ийн холбоос (watch, youtu.be, Shorts) нэмнэ — нийт 20 хүртэл, гарчиг заавал биш, «Дээш / Доош»-оор эрэмбэлнэ.
Сайтад `#videos` хэсэг бичлэгтэй үед л харагдана (`public_content/home` → `video-items` + `video-extra`; `site-content.js` → `videoList` → `applyVideos`).
Цэсний «Бичлэг» холбоос (`data-videos-link`; header, drawer, footer — `tools/lib/layout.mjs`) мөн бичлэгтэй үед л харагдана, дэд хуудсанд нүүрний бичлэгээр.
Зураг дээр дарахад `main.js` тоглуулагчийг газар дээр нь нээнэ (YouTube = youtube-nocookie.com; сайтын болон оруулсан бичлэг = `<video>`).
Тоглуулагч нээлттэй байх үед Firestore-ийн шинэ агуулга ирсэн ч бичлэгийн хэсгийг дахин зурахгүй (`applyVideos` — үзэж буй бичлэг тасрахгүй).

**Бичлэг шууд оруулах (Vercel Blob, 2026-12).** Firebase Spark-д файл хадгалах сан байхгүй тул бичлэгийн файл Vercel Blob-ийн НЭГ
нийтийн (Public) store-д байрлана: бичлэг бүр `video/<32 hex>.mp4` + ижил нэртэй `.jpg` нүүр зураг, нийтийн хаяг
`https://<store>.public.blob.vercel-storage.com/video/<id>.mp4`.

- **Урсгал** (`admin/video-upload.js`): файлыг шалгана (`admin/video-rules.js`: ≤ 1 GB, ≤ 3 минут) → хөтөч дотор Mediabunny-ээр
  (`assets/vendor/mediabunny.js`, MPL-2.0, өөрчлөөгүй хуулбар; ЗӨВХӨН admin-д, файл сонгоход л ачаална — нийтийн хуудсанд ачаалагдахгүй)
  H.264 + AAC MP4 болгон жижигрүүлнэ (540×960 дотор, ~1.2 Мбит/с; аль хэдийн жижиг H.264 бичлэгийг дахин шахахгүй, зөвхөн цэвэр MP4 болгоно)
  → 1 дэх секундийн кадраас нүүр зураг → `POST /api/admin-video` `start` → хөтчөөс store руу шууд PUT (файл манай серверээр дамжихгүй) → `verify`.
- **Зөвшөөрлийн зам** (`api/admin-video.js`, `api/_lib/admin-video-api.js`, `video-store.js`): Origin → JSON → Firebase ID token (admin
  allowlist) → бие ≤ 4 KB → үйлдэл. `start` нь хөтчөөс юу ч авахгүй: id, зам, төрөл (`video/mp4` | `image/jpeg`), дээд хэмжээ
  (40 MB | 400 KB), хугацаа (30 мин)-г сервер тогтооно; байгаа файлыг дарж бичихгүй. `@vercel/blob`-ийг зөвхөн `video-store.js` импортолно.
- **Өгөгдөл.** `video-items`-д хуучин код таних төрлүүд л (YouTube, `/assets/video/*.mp4`) үлдэнэ; оруулсан бичлэг тусдаа
  `video-extra` = `[{ url, title, hidden, at }]` (`at` = бүтэн жагсаалт дахь байр) түлхүүрт. Хуучин код үл мэдэх түлхүүрийг үл тооно,
  хадгалахдаа хэвээр үлдээнэ → deploy-г буцаасан (rollback) ч сайт эвдрэхгүй, зөвхөн оруулсан бичлэг харагдахгүй. Нэгтгэх / салгах:
  `site-content.js` → `videosToMemory` / `videosToStored`. Тест: `tools/test/video-gates.test.mjs` (хуучин `site-content.js`-ийн
  хөлдөөсөн хуулбар `tools/test/fixtures/site-content-d1ec4da.js`-ээр шинэ өгөгдлийг уншуулна). Буцаасан үеийн хоёр үр дагавар:
  зөвхөн оруулсан бичлэг үлдсэн бол (`video-items: []`) хуучин код «Бичлэг» хэсэг, цэсний холбоосыг нууна; хуучин admin-аар
  жагсаалтыг өсгөж оруулсан бичлэгтэй нийлээд 20-оос хэтрүүлбэл шинэ admin илүү мөрийг устгахыг шаардана (сайт эхний 20-ийг үзүүлнэ).
- **Гурван шалгуур.** Байршуулсан бичлэгийн хаягийн regex `site-content.js` (`HOSTED_VIDEO`), `main.js` (`VIDEO_HOSTED`),
  `api/_lib/video-store.js` (`HOSTED_VIDEO`) гуравт ЯГ ижил байх ёстой — тест тулгана.
- **Устгал.** Мөрийг «Устгах» → «Хадгалах» дарахад admin `delete` дуудна; сервер `public_content/home`-ийг ӨӨРӨӨ уншиж, тэнд id нь
  ороогүй бичлэгийн хоёр файлыг л устгана (ашиглагдаж буйг `kept`-д буцаана — admin түүнийг «устлаа» гэж хэлэхгүй). Баримт
  уншигдаагүй бол юу ч устгахгүй; баримт огт алга (нүүр хуудсыг хараахан хадгалаагүй) бол зөвхөн `settings/site` уншигдаж
  байвал устгана — Firestore-ийн клиент аливаа 404-ийг «баримт алга» болгодог тул буруу төсөл рүү заасан сервер нийтэлсэн
  бичлэгийг «холбоосгүй» гэж харах ёсгүй. Оруулаад хадгалаагүй бичлэгийн мөрийг устгах, «Болих» → файл тэр дороо устна.
  Хадгалалгүй гарсан / хуудсаа хаасан үеийн файл болон бусад үлдэгдлийг өдөр бүрийн cron (`api/_lib/video-sweep.js`; бусад бүх
  ажлын дараа, ≥ 30 с үлдсэн үед) арилгана: нэр нь манай хэлбэртэй, 48 цагаас хуучин, нийтэлсэн агуулгад огт байхгүй, нэг
  удаад ≤ 10 объект; `public_content/home` баримт байхгүй эсвэл уншигдаагүй бол ЮУ Ч устгахгүй (нүүр хуудсыг admin-аас анх
  хадгалснаас хойш л ажиллана).
- **Нууцлал.** «Сайтаас нуух» нь нууцлал биш — файл нээлттэй хэвээр, ХАЯГ нь ч нийтэд харагдана (`public_content/home`-ийн
  `values` нийтэд уншигддаг, deploy бүр түүнийг хуудасны эх кодод шингээдэг). Нийтэд гаргах зөвшөөрөлгүй бичлэгийг оруулж
  хадгалахгүй. Бүр мөсөн авах = «Устгах» + «Хадгалах» (CDN-ий хуулбар ~1 минут, өмнө үзсэн хүний хөтчийн түр хуулбар 1 хоног
  хүртэл үлдэж болно). Оруулсан файлд эх бичлэгийн гарчиг, байршил, төхөөрөмж, огнооны мэдээлэл үлдэхгүй
  (`tools/test/video-metadata.test.mjs`, зохиомол бичлэгээр).
- **Хязгаар.** Нийт 20 бичлэг (YouTube, сайтын, оруулсан нийлээд). Store-д ≤ 80 объект (`store_full`) — ЗӨӨЛӨН хязгаар:
  зөвшөөрөл олгох үед л тоолно (нөөцлөхгүй), зөвхөн admin хүрч чадна; зорилго нь мартагдсан файл хязгааргүй өсөхөөс сэргийлэх.
- **Тохиргоо (эзэмшигч, нэг удаа).** Vercel → төсөл → Storage → Create → Blob → **Public** → бүс **Tokyo (hnd1)** → төсөлд холбох
  (**Production** хангалттай: зам зөвхөн `https://www.skinaid.mn` origin-д хариулдаг, cron зөвхөн production дээр ажилладаг тул
  Preview-д store-ийн эрх хэрэггүй). Vercel `BLOB_STORE_ID`-г өөрөө тавина (нэвтрэлт = Vercel OIDC, урт хугацааны нууц түлхүүргүй). OIDC
  ажиллахгүй бол холболтын «read-write token» сонголтыг идэвхжүүлнэ (`BLOB_READ_WRITE_TOKEN` — байвал түүнийг хэрэглэнэ, код
  өөрчлөхгүй). Store холбоогүй үед admin-д «идэвхжээгүй» гэсэн мөр гарч, бусад бүх зүйл хэвээр ажиллана. Access, бүсийг үүсгэсний
  дараа солих боломжгүй. Store үүссэний дараа хийж болох чангаруулалт: гурван шалгуурын regex-д store-ийн яг ID-г тогтоох
  (одоо ямар ч нийтийн Blob store-ийн хаяг хэлбэрээрээ тэнцэнэ; admin хадгалахдаа хаягийг манай store-ийн буцаасантай тулгадаг).
- **Mediabunny шинэчлэх:** `assets/vendor/NOTICE.md` (хувилбар, sha256, алхам).
- **`package.json` → `overrides`.** `@vercel/blob` 2.9.0 → `@vercel/oidc` 3.8.10 → `@vercel/cli-config` 0.3.1 нь `zod` 4.1.11-ийг дагуулж,
  `npm audit`-д шинэ «high» (GHSA-mrhx-c7xc-m3w5) гаргадаг байсан тул тэр нэг багцын `zod`-ийг төслийн аль хэдийн ашигладаг ^4.6.7 руу
  заасан. `@vercel/blob` засагдсан `@vercel/oidc` руу шилжмэгц энэ мөрийг авна (`npm ls zod`, `npm audit`-аар шалгана).

Нийтлэг цэс, лого, footer-ийг «Нүүр хуудас»-аас засна. Нүүрний hero, зөвлөгөөний карт,
холбоо барих тохиргоо, үйлчилгээний каталогийн товч нь одоогийн засварлагчийг нээнэ.
«Үйлчилгээ» болон «Сэтгэгдэл» хэсгээс шинэ карт нэмж, харагдах байрлалыг сонгоно.
Нэмсэн мөрийг нууж эсвэл устгаж болно. Анхнаасаа сайтад байсан картыг нуухдаа байрлалд 0 оруулна.
Түгээмэл асуултыг нэмэх, нуух, устгах, дараалал солих боломжтой. «Урьдчилан харах» нь хадгалахаас өмнөх хуудсыг харуулна.

Нийтийн засвар `public_content/{page}` баримтад хадгалагдана.

Vercel-ийн production build нь өмнөх серверийн Firestore унших эрхээр нийтийн мэдээллийг уншаад
`dist/` дотор статик HTML үүсгэнэ. Эх файл болон preview-г локал дээр `npm ci`,
`node tools/build.mjs --check`, `node --test 'tools/test/*.test.mjs'`, `node deployment/build.mjs` командаар шалгана.
Хөтөч шинэ засварыг дараагийн ачаалалд уншина. Firestore тасарвал хамгийн сүүлд гарсан HTML харагдана.

Production-д оруулахдаа `firestore.rules`-ийг Firebase console-оос нийтэлнэ.
Шөнийн шинэчлэлд Vercel-ийн үндсэн салбарын deploy hook URL-ийг GitHub Actions-ийн
`SITE_CONTENT_DEPLOY_HOOK` secret-д тохируулна. Workflow өдөр бүр Улаанбаатарын цагаар
04:17-д ажиллаж, үндсэн салбарын тухайн хувилбарыг дахин build хийнэ.

### Өгөгдлийн бүтэц (Firestore)

- `bookings/{id}` — `name, phone, service, date, message, status(new|contacted|confirmed|cancelled), source('web'), createdAt`, admin нэмдэг: `note, updatedAt, updatedBy`.
  Хэн ч **зөвхөн үүсгэж** чадна (талбар бүр дүрмээр шалгагдана); унших/засах/устгах — зөвхөн admin.
- `bookings/ub_{ubId}` — сайтын онлайн (UB Beauty) захиалгын хуулбар: `source('ub'), status('new'), ubId, service, date, time, doctor, createdAt`
  — **нэр, утас, мессежгүй**; id нь UB Beauty-ийн захиалгын дугаараас тогтдог тул давхардахгүй. Admin нэмдэг: `note, updatedAt, updatedBy`
  (`status`-ыг admin ашиглахгүй — жинхэнэ төлөв UB Beauty-ээс уншигдана).
- `settings/site` — `hours, phone, email, promoEnabled, bookingEnabled` — нийтэд уншигдана, admin бичнэ.
- `settings/catalog` — `services[] (id,c,n,d,t,p,hidden,hiddenSite,ub?,ubOff?), packages[] (id,name,price,hidden)`, `ubSyncedAt` — нийтэд уншигдана, admin бичнэ.
- `settings/home` — `hero{badge,titlePre,titleEm,titlePost,text,btnPrimary,btnSecondary,stats[≤3]{num,suffix,label}}, posts[≤12]{id,cat,title,text,by,img,url,hidden}, baseRev` —
  нийтэд уншигдана (зөвхөн нүүр хуудас; нүүр нээх бүрт 3 read болно), admin «Нүүр хуудас» бичнэ. Урт, төрөл, escape: `assets/js/home-render.js`
  LIMITS + norm() (сайт, admin, build бүгд дамжуулна). `firestore.rules` validHero/validPost нь зөвхөн бүтэц (түлхүүр, ≤3 / ≤12) ба
  зураг/холбоосын схемийг шалгана — Firestore дүрэм нэг хүсэлтэд ≤ 1000 илэрхийлэл үнэлдэг тул талбар бүрийг шалгадаг хувилбар
  хадгалалт бүрийг «Эрх хүрэхгүй» болгож байсан (2026-11-26). `baseRev` = хадгалах үеийн `content/home.json`-ийн хувилбар (index.html `data-home-rev`).

- `messenger_*`, `ai_runs` — Messenger AI (доорх «Messenger AI» хэсэг).

### Дүрэм шинэчлэх

`firestore.rules`-ийг засаад Firebase console → Firestore Database → Rules editor-т бүхэлд нь буулгаж **Publish** дарна
(эсвэл `npm i -g firebase-tools && firebase login && firebase deploy --only firestore:rules`). Repo дахь файл болон console
дээрх дүрэм үргэлж ижил байх ёстой. Анхаар: Rules хэлэнд `service` түлхүүр үг тул `data.service` биш `data['service']` гэж бичнэ.

### App Check (reCAPTCHA) — бот/флудаас хамгаалалт

Firestore нь зөвхөн **баталгаажсан вэб аппаас** (skinaid.github.io / localhost дээр ажиллаж буй сайт, admin) ирсэн хүсэлтийг
хүлээн авна. Хуудас ачаалахад `assets/js/app-check.js` reCAPTCHA-аар (хэрэглэгчид харагдахгүй, score-based) App Check token авч,
Firestore хүсэлт бүрд хавсаргана. Token-гүй хүсэлт (скрипт, REST, өөр сайт) Firestore-оос `permission-denied` авна —
дүрэм хүртэл ч хүрэхгүй. Энэ нь «бот 20,000 write/өдөр квотыг дуусгах» эрсдэлийг хаана.

| Зүйл | Хаана |
|---|---|
| reCAPTCHA түлхүүр «SkinAid Web» | https://www.google.com/recaptcha/admin → SkinAid Web (Google Cloud төсөл `skinaid-mn`, домэйн: `skinaid.github.io`, `localhost`) |
| Сайтын түлхүүр (нийтийн) | `assets/js/firebase-config.js` → `RECAPTCHA_SITE_KEY` — HTML-д ил байдаг, нууц биш; нууц түлхүүр (secret) хаана ч хэрэглэгдэхгүй |
| Апп бүртгэл | Firebase console → App Check → Apps → SkinAid Web → provider «Fraud Defense (reCAPTCHA Enterprise)», Token TTL 1 цаг, App risk Medium (0.5) |
| Enforce | Firebase console → App Check → APIs → Cloud Firestore → **Enforced**. Authentication-д enforce хийгээгүй (нэвтрэлт App Check-гүй ч ажиллана) |
| Metrics | App Check → APIs → Cloud Firestore: Verified / Unverified (outdated, invalid, missing) хүсэлтийн график |

**Квот.** reCAPTCHA Essentials багц: сард **10,000 assessment** (= шинэ App Check token авах тоо) үнэгүй, кредит карт/Blaze шаардахгүй.
Нэг зочин нэг нээлтэд 1 token авч 1 цаг (TTL) хадгална (IndexedDB) — дараагийн хуудас нээлтүүд token дахин авахгүй.
Квот дуусвал token авалт алддаг → сайт fallback (Messenger/и-мэйл/SMS) панел руу, admin «permission-denied» харуулна;
дараагийн сар автоматаар сэргэнэ. Хэрэглээг reCAPTCHA admin → Analytics-аас харна. Хэт их бол TTL-ийг Firebase console-оос
уртасгаж (1 цаг → 1 өдөр) token авалтыг цөөлнө (урт TTL = нэг token-оор удаан бичиж болох тул 7 хоногоос хэтрүүлэхгүй).

**Яаралтай унтраах.** Firebase console → App Check → APIs → Cloud Firestore → ⋮ → Unenforce. Сайтын код өөрчлөгдөхгүй
(token авсаар байна, зөвхөн шаардахаа болино). Дахин асаахдаа Enforce.

**Локал хөгжүүлэлт.** `http://localhost:8765` дээр reCAPTCHA шууд ажиллана (`localhost` домэйн түлхүүрт бүртгэлтэй).
`127.0.0.1`, өөр хост, эсвэл reCAPTCHA скрипт блоклогдсон (adblock) үед debug token хэрэглэнэ:

1. Браузерын console-д `localStorage.setItem('skinaid:appcheck-debug', 'true')` гээд хуудсыг дахин ачаална — console-д
   `App Check debug token: xxxxxxxx-...` гэж хэвлэгдэнэ (localhost/127.0.0.1 дээр л идэвхжинэ, `app-check.js`).
2. Firebase console → App Check → Apps → SkinAid Web → ⋮ → Manage debug tokens → Add → тэр token-ийг нэрлэж хадгална.
3. Дараа нь уг браузер дээр Firestore хүсэлт баталгаажна. Болих: `localStorage.removeItem('skinaid:appcheck-debug')`.
   Debug token-ийг хэнтэй ч хуваалцахгүй (App Check-ийг тойрдог); ажлаа дуусаад console-оос устгаж болно.

**Түлхүүр солих / домэйн нэмэх.** skinaid.mn домэйн холбоход reCAPTCHA admin → SkinAid Web → Settings → Domains-д `skinaid.mn`,
`www.skinaid.mn` нэмнэ (Firebase Authentication → Authorized domains-д мөн). Түлхүүрийг бүхэлд нь солих бол: reCAPTCHA admin-д
шинэ score-based түлхүүр (төсөл skinaid-mn) үүсгэж → Firebase console → App Check → Apps → SkinAid Web → ⋮ → Edit → шинэ
сайтын түлхүүр → `firebase-config.js` → `RECAPTCHA_SITE_KEY` солиод `node tools/build.mjs` ажиллуулна (firebase-config.js →
app-check.js → backend.js/admin.js → HTML бүгд шинэ hash авна; `?v=`-г гараар бүү өөрчил), `--check`-ээр шалгаад push.
Хуучин түлхүүрийг хэрэглэгчдийн token (TTL 1 цаг) дуусахыг хүлээгээд устгана.

**Шалгах.** Сайтаас захиалга илгээхэд «Хүсэлт тань бүртгэгдлээ» гарч admin-д орж ирнэ; App Check → APIs → Cloud Firestore
metrics дээр Verified 100% ойролцоо. Token-гүй хүсэлт татгалзагдаж буйг шалгах: console-д
`fetch('https://firestore.googleapis.com/v1/projects/skinaid-mn/databases/(default)/documents/settings/site').then(r => r.status)`
→ `403` (өмнө нь 200 байсан). Google-ийн нөхцөлөөр reCAPTCHA-ийн тэмдэг (badge) нуугдсан тул сайтын footer болон admin нэвтрэх
картад «Энэ сайт reCAPTCHA-аар хамгаалагдсан…» мэдэгдэл заавал байна — устгаж болохгүй.

### Admin нэмэх / хасах

1. `firestore.rules` → `isAdmin()` доторх жагсаалтад Google и-мэйлийг нэмж, дүрмийг дахин Publish хийнэ (жинхэнэ хамгаалалт энд).
2. `assets/js/firebase-config.js` → `ADMIN_EMAILS`-д мөн нэмж push хийнэ (admin хуудасны цэс харуулахад л хэрэглэнэ).

### Хязгаар, анхаарах зүйл

- Spark квот: өдөрт 50,000 read, 20,000 write, 1 GiB хадгалалт (Номхон далайн цагаар шөнө дунд = Улаанбаатарын ~16:00-д шинэчлэгдэнэ). Сайт нэг нээлтэд 2 read.
  Admin: нэвтрэх/дахин ачаалах бүрт сүүлийн ≤300 захиалга + 2 read; шинэ захиалга бүрт 1 read; статус хадгалах 1 write + 1 read; тохиргоо/каталог хадгалах 1 write.
  Жагсаалт сүүлийн 300 захиалгыг харуулна, хуучныг «Цааш ачаалах» товчоор татна. Квот дуусвал сайт fallback панел руу, admin «Дахин холбогдох» товчтой мэдэгдэл харуулна.
- Шинэ захиалгын и-мэйл/SMS мэдэгдэл **байхгүй** (Cloud Functions Blaze шаарддаг). Admin хуудсыг нээлттэй байлгавал бодит цагт
  шинэчлэгдэж, "Шинэ захиалгын мэдэгдэл асаах" дарсан бол браузерын мэдэгдэл + дуу гарна.
- Захиалга үүсгэх нь нийтэд нээлттэй тул спам ирж болно: App Check (reCAPTCHA, дээрх хэсэг) + дүрмийн хатуу validation + маягтын honeypot талбар хамгаална.
  Спам ирвэл admin-д тухайн төлөвөөр («Шинэ») шүүгээд «... төлөвтэй N-ийг устгах» товчоор багцаар цэвэрлэнэ (жинхэнэ захиалгаа эхлээд «Холбогдсон» болгоно).
- Firebase web config (`apiKey` гэх мэт) нууц биш, нийтэд ил байх зориулалттай. Аюулгүй байдал нь дүрэм + allowlist.
- Захиалгын өгөгдөл хувийн мэдээлэл тул admin хуудсыг зөвхөн итгэлтэй төхөөрөмжөөс нээж, ажлаа дуусаад "Гарах" дарна.
- SDK хувилбар (`12.16.0`) `firebase-config.js`-ийн `SDK_VERSION` болон `assets/js/*.js`, `admin/*.js` доторх бүх gstatic import URL-д ижил байна; шинэчлэхдээ бүгдийг нь солино (`node tools/build.mjs --check` зөрүүг илрүүлнэ).

## Messenger AI (Facebook Messenger-ийн AI туслах)

**1-р үе шат — «Суурь, сүүдэр» (2026-11-25):** Messenger-т ирсэн асуулт бүрт AI хариуны НООРОГ бичнэ. **Үйлчлүүлэгч рүү юу ч
илгээхгүй** — илгээх код (Send API) огт байхгүй (`tools/test/messenger-architecture.test.mjs` шалгана). Ажилтан Meta Inbox-оос
өөрөө хариулж, admin → «Messenger AI» → «Асуултууд»-д «Зөв / Бага зэрэг засах / Буруу» гэж үнэлнэ. Эмнэлгийн асуулт, гаж нөлөө, зураг/видео/дуу,
гомдол, мөнгө буцаалт, хөнгөлөлт, жирэмсэн/хүүхэд үргэлж «Ажилтанд шилжүүлнэ» (код шийднэ, AI биш — `api/_lib/social/policy.js`).
Дараагийн үе шат: 2 = сургалт ба eval (доорх «Сургалт»), 3 = зөвшөөрсөн сэдвээр автомат (доорх ««Автомат» горим»).

**«Асуултууд» таб (хуучнаар «Ноорог», нэрийг эзэмшигч 2026-12-18 баталсан):** шүүлт «Бүгд · Ажилтанд шилжсэн · AI хариулсан ·
Хянаагүй · Чатаар цаг захиалга», доор нь сонгосон шүүлтийн нэг мөр тайлбар. «AI хариулсан» нэр зөвхөн AI бүх үйлчлүүлэгчид шууд
хариулж байгаа үед (горим «Автомат», үзэгчид «Бүгд», зогсоолтгүй, сервер илгээж чадна — туузтай ижил нөхцөл), бусад үед «AI хариулж
болох». Картын тэмдэг серверийн хадгалсан `labels.route`-ыг биш чиглэлийн түлхүүрийг (`admin/messenger-lib.js` `routeBadgeText`)
харуулна — хуучин карт ч шинэ нэрээр. Тоолуур: «Сүүлийн 30 асуулт (эхний – сүүлийн огноо) · хянаагүй N» (бүгдийг ачаалсан бол «Нийт»).

**3-р үе шат — «Автомат» горим (2026-11-26):** горимыг «Автомат» болгоход AI зөвшөөрсөн сэдэвт (чиглэл `auto_candidate` — admin-д илгээсэн бол «AI хариулсан», үгүй бол «AI хариулж болох»)
Messenger-т **шууд хариулна**; «Ажилтанд шилжүүлнэ» чиглэлд (эмнэлгийн асуулт, гаж нөлөө, гомдол, мөнгө, зураг/видео, AI-ийн
алдаа, сарын хязгаар) тогтмол текстээр «хариуцсан ажилтанд шилжүүллээ» гэж мэдэгдээд тэр ярианд **чимээгүй** болно (ажилтан хариулах хүртэл,
эсвэл 12 цаг). «Хүн хянана» чиглэлд (хориотой хэллэг, эх сурвалжгүй) юу ч илгээхгүй — ноорог л. Чимээгүй байдлын ганц үл хамаарах
зүйл: чатаар авсан захиалгын **төлбөрийн төлөв** (доорх «Чатаар цаг захиалах» → «Төлбөр»); захиалгын алхмын дундуур ирсэн
зураг / файл эхний удаад захиалгыг таслахгүй (мөн тэнд → «Зураг / файл урсгалын дунд»).

- **Илгээх цор ганц зам:** `api/_lib/outbound.js` → `sendGuarded()` → `api/_lib/social/meta-send.js` (`POST /me/messages`,
  `messaging_type: RESPONSE`). Архитектурын тест: Send API-г зөвхөн `meta-send.js`, түүнийг зөвхөн `outbound.js` импортолно;
  `outbound.js`-ийг `runtime.js` зөвхөн `pipeline.js`-д өгнө; агент, admin-ийн туршилт/eval, cron хэзээ ч илгээхгүй.
- **Хамгаалалт (бүгд биелэх ёстой):** хүлээн авагч (PSID) зөвхөн webhook-ийн санах ойгоос — хаана ч хадгалагдахгүй тул cron /
  гацсан event-ийн нөхөлт илгээхгүй; тохиргоог илгээхийн өмнө дахин уншина (горим «Автомат», яаралтай зогсоолтгүй, үзэгчид);
  яриаг манай апп эзэмшсэн (standby биш), төлөв `bot` (ажилтных `human` ярианд ЗӨВХӨН төрөл `pay` — төлбөрийн төлөвийн
  хариу; ярианы төлөв, шилжсэн мөчийг өөрчлөхгүй); сүүлийн мессежээс ≤ 23.5 цаг; ярианд өдөрт ≤ 40, нийт өдөрт ≤ 500;
  `messenger_outbound/o_<event>`-ийг exists=false-оор эзэмшсэний дараа л илгээнэ (нэг мессежид хамгийн ихдээ НЭГ хариу; алдаа,
  тасалдалд дахин илгээхгүй).
- **Үзэгчид:** `autoAudience: test` (анхдагч) — зөвхөн `testThreads` (≤ 10 ярианы id; admin → «Ноорог» картын «Туршилтын акаунт
  болгох»); `all` — бүх үйлчлүүлэгч. Туршилтын биш ярианд сүүдэр хэвээр.
- **AI гэдгээ хэлнэ — нэг мөрөөр (2026-12-01, «хүний дуу хоолой»):** ботын эхний мессеж, 24 цагийн завсарлагын дараа,
  ажилтнаас буцахад (мөн ажилтных ярианд төлбөрийн төлөвийг хэлэх эхний удаа, ажилтан хариулсны дараах удаа бүр — ажилтан
  бичсэн гэж ойлгогдохгүй; товч дахин дарахад давтагдахгүй) «Сайн байна уу! SkinAid-ийн AI туслах Номин байна.» гэсэн НЭГ мөр, хоосон мөр, дараа нь хариу
  (`disclosure.js` `aiIntro`; нэр = `ASSISTANT_NAME` ганц тогтмол, хоосон бол «…AI туслах байна.»); AI-ийн хариу бүрийн доор
  «Ажилтантай ярих» quick reply; захиалгын алхмын мессеж танилцуулгын мөртэй явбал (яриа «цаг авъя»-гаар эхэлсэн г.м.) мөн
  сүүлийн товч болж нэмэгдэнэ (`agent.js` `flowTexts`; товчтой загвар, 13 товчтой цэс, шилжүүлэх мессежид үгүй). Тэр мөрөөс БУСАД кодын бичсэн текстэд (шилжүүлгийн текст, зургийн загвар, захиалгын
  урсгал) «AI», «бот», «автомат» гэсэн үг байхгүй; шилжүүлэх хэллэг = «хариуцсан ажилтанд шилжүүллээ»; аюулгүй байдлын
  агуулга (103, хүнд шинжийн жагсаалт, «хариу хүлээлгүй … залгах», утас, «зураг эмчийн үзлэгийг орлохгүй») хэвээр.
  «AI туслах» гэсэн үг хасагдсанаар утга алдагдахгүйн тулд яаралтай ба зургийн текст баримтыг үгээр хэлнэ: «Ажилтан таны
  мессежийг хараахан уншаагүй байна.», «Зураг, бичлэгийг тань хараахан хэн ч үзээгүй байна.» (хүний дуу хоолойтой текст
  «ажилтан уншаад хариулсан» гэж уншигдах ёсгүй); төлбөр буцаалтын текстэд «шилжүүллээ» хэнд гэдэгтэйгээ.
- **Үнэнч байдал (сулруулж болохгүй):** AI туслах хүн гэж хэзээ ч хэлэхгүй, AI гэдгээ үгүйсгэхгүй; үйлчлүүлэгч «хүн үү, бот
  уу», «хэн бэ», «нэр хэн бэ», «эмч үү» гэж асуувал нэг өгүүлбэрээр үнэнийг («AI туслах» гэдэг үгтэй; нэрээ дангаар нь биш)
  хэлээд үргэлжлүүлэн тусална (prompt-ийн 11-р дүрэм, prompt `2026-12-01b`; зөвхөн тэр асуулт дангаараа ирсэн үед «мэндчилгээ»
  гэж ангилна — өөр асуулттай хамт бол 1–3-р дүрэм хэвээр; «Брэнд дуу хоолой» ба ажилтны баталсан жишээ үүнийг өөрчилж
  чадахгүй — 12-р дүрэм; «сайн» жишээний хариу хүн / ажилтан гэж танилцуулсан бол prompt-д орохгүй, `examples.js`
  `human_claim`). Кодын давхар хамгаалалт: хариунд «би хүн», эзэн биегүй «хүн байна» / «үгүй ээ, хүн», «бот биш(ээ)», «би
  эмнэлгийн ажилтан», «би Номин, SkinAid-ийн ажилтан», «энд ажилладаг» гэх мэт хэллэг байвал `human_claim` (блоклох lint,
  `guardrails.js findHumanClaim`) → «Хүн хянана» (үйлчлүүлэгчид явахгүй). Мэдэгдэж буй хязгаар: «Тийм ээ, эмч байна.» нь
  «өнөөдөр эмч байна уу?»-ын үнэн хариутай ижил бичигддэг тул lint барихгүй — prompt ба eval-ийн `must` хариуцна.
  Тест: `tools/test/messenger-human-voice.test.mjs`.
- **Ажилтныг таслахгүй:** амьд ярианд echo-г `strict` бодлогоор ангилна (тодорхойгүй echo = ажилтан → бот чимээгүй;
  давтагдсан текстийн «Meta загвар» дүрэм үйлчлэхгүй — ажилтны хадгалсан хариу ч давтагддаг). Илгээхийн яг өмнө ярианы
  хүлээгдэж буй event-ийг дахин шалгана (AI бодож байх хооронд ажилтан хариулсан бол илгээхгүй). Ботын өөрийн илгээсэн
  мессежийг ярианд логик байрлалд нь тавина (`conversation-logic.js`); Meta-ийн mid-г түүхийгээр хадгалахгүй.
  Дараалал алдагдсан echo (2026-12-12): ботыг дуугүй болгох гэж буй ШИНЭ «ажилтан» echo-гийн араас тэр багцад үйлчлүүлэгчийн
  мессеж байхгүй бол (Meta-ийн автомат хариу мессежээсээ түрүүлж ирсэн байж болзошгүй) юу ч бичилгүй түгжээг тайлж, echo-гийн
  мөчөөс 15 с хүртэл (`ECHO_WAIT_MS`) НЭГ удаа хүлээгээд дахин уншина (`pipeline.js`, үйлдэл `echo_wait`): хоцорсон мессеж ирсэн
  бол жинхэнэ дарааллаар нь ангилна (мессежээс ≤ 8 с → автомат, бот мессежид хариулна; ажилтны мөч, «төлчихлөө»-гийн хаалт
  хөдлөхгүй), ирээгүй бол ажилтан. Хоцорсон мессежийн webhook чөлөөтэй түгжээг авч хоёуланг нь хамт боловсруулж болно. Зөвхөн
  амьд ярианд, хүлээн авагчтай ганц ярианы webhook-д (бусад үйлчлүүлэгчийн хариуг саатуулахгүй), хугацааны төсөвт багтвал
  (`ECHO_WAIT_SPARE_MS`); ажилтан идэвхтэй ярианд (12 цаг идэвхгүй бол хүлээнэ), сүүдэрт, яаралтай зогсоолтод, cron-ын нөхөлтөд
  хүлээхгүй. Хүлээх хооронд echo «хүлээгдэж буй» хэвээр — илгээхийн өмнөх шалгалт (`outbound.js staffStepped`) өмнөх шигээ харна.
  Хүлээсэн дуудлагын дараагийн тойрогт AI-д хугацаа хүрэлцэхгүй (≈ 35 с үлдэнэ, `AGENT_MIN_LIVE_MS`) бол хоцорсон мессежийг автомат
  echo-той нь хадгалаад хариулахгүй үлдээнэ — түгжээ хүлээж байсан мессежийн өөрийн webhook бүтэн төсвөөрөө хариулна. 8 с-ийн дүрэм
  одоо дарааллаас үл хамааран үйлчилнэ: мессежийн webhook хоцорсон ч ажилтны ≤ 8 с-ийн хариу автомат гэж тооцогдож бот хариулна
  (дарааллаараа ирсэн үеийнхтэй ижил; өмнө нь бот дуугүй болдог байв).
- **Хуучин / дараалал алдагдсан мессеж:** 15 минутаас хуучин, эсвэл ботын аль хэдийн хариулснаас өмнөх мессежид хариу
  илгээхгүй (`stale`); эрсдэлийн дохиог тухайн багцын мессежийн текст дээр заавал шалгана.
- **Яаралтай шинжийн үг (2026-12-12; `intents.js EMERGENCY_STEMS` — эзэмшигч баталсан 15 бүлэг):** ухаан алдах / балартах /
  муужрах, ухаангүй байх, ухаан орохгүй; амьсгал давчдах / боогдох / хэцүү / хүнд / тасрах, амьсгаадах, агаар хүрэхгүй, хоолой
  боогдох / хаагдах, цээж давчдах / базлах, анафилакс; багтраа (одоо: «багтраад», «багтраа хөдөлчихлөө»); нүд харахгүй /
  бүрэлзэх / бүдэг харагдах, нүдний өмнө харанхуйлах, хараа гэнэт бүдгэрэх / муудах / алдах, «харахгүй болчихлоо», нүд / юм
  давхар харагдах, сохрох; цус их гарах / урсах / тогтохгүй / гоожих, цусрах; харшлах (үйл үг); уруул, хумс, хуруу хөхрөх,
  уруул / тарьсан газар цайх, нүүр цайчихах, тарьсан газар хөх / цагаан / хар болох, цайрах, харлах, нүүр цонхийх; толгой
  эргэх / эргэлдэх; зүрх дэлсэх / түгших / давчдах / түргэсэх / хүчтэй цохилох, цээж өвдөх; цус харвах, хэл ээдрэх, нүүр / ам
  мурийх / хазайх, нэг тал унжих / саажих; таталт өгөх, татвалзах; мэдээ алдах; бөөлжих / огиулах / дотор муухайрах («бөөлжих
  гээд байна» ч); үхжих, үхжил үүссэн; нүүр, уруул, хоолой, хэл хөөх → кодын гаж нөлөөний дохио (`side_effect`): AI юу гэж
  ангилсан ч ажилтанд, 103-тай яаралтай текст. Гурав дахь аудитаар (2026-12-12) нэмж барина: «ухаан алдмаар / дотор
  муухайрмаар / толгой эргэмээр байна», «толгой эргэлдэнэ», «нүд сохрох шиг / гээд байна», «нүдэнд (нэг нүдээр) юм харагдахгүй»,
  «цус тогтдоггүй байна», «цус харваад байна», «цус харвасан хүн шиг болчихлоо», «нэг тал гэнэт унжсан», «эпилепсийн / халууны /
  миний таталт ирлээ», «гэнэт таталт болоод унасан», «татаад унлаа», филлер / тарилгын дараа «үхжсэн арьс … арилгах уу»
  (захиалгын урсгал дунд ч — урсгал тасарна). Өмнө нь эдгээрийг ЗӨВХӨН AI ангилдаг байв (шилжүүлгийн текстийн `SEVERE_RE` нь
  зөвхөн текст сонгодог). Үгийн хооронд 2–3 үг, цэг таслал («Амьсгал маш их давчдаад», «Ухаан, алдлаа»), гар утасны «ү → у»,
  «ө → о» бичлэг («Нуд харахгуй», «Зурх дэлсээд»), «ү»-гийн оронд латин «y», «v» («Нyд харахгyй») ч барина. Зорилго нь ОДОО
  илэрч буй шинж — бие даасан аудит, дахин аудит, гурав дахь аудитын (2026-12-12) жишээгээр орохгүй болгосон: асуулт, боломж («… харшлах уу», «цус
  их гардаг уу», «бөөлжих магадлалтай юу», «нүүр мурийх уу», «нүд харахгүй болох уу», «сохрох уу», «зүрх дэлсэх үү», «тарьсан
  газар хар болох уу», «сайн болох болов уу»), өвчний түүх («багтраатай хүн», «цус харвалт болж байсан», «ухаан алдаж байсан
  хүн» — таслалгүй, «таталт өгдөг хүн», «цус тогтдоггүй хүн», «аав маань саажсан»), төрх («… цонхийсон юм шиг / цонхийж
  харагддаг», «ам хазайсан юм шиг», «нэг тал унжсан, лифтинг хийлгэх үү», «нүдэнд харагдахгүй жижиг батга», «хар хүрээг
  харагдахгүй болгох»), ханиад, дуу сөөх («ханиад хүрээд хоолой битүүрчихсэн», «хоолой хаагдсан тул бичиж байна»), «өрөөнд
  агаар хүрэхгүй», «амьсгал хүнд хүмүүст», «ухаан алдуулж хийх» (мэдээ алдуулалт),
  эмчилгээ, нэр үг («утасны / нүүр / зовхины / лифтинг таталт» — эмчилгээний байрлалын үг өмнө нь, «хөл таталт», «нүх сүв
  боогдох», «цусархаг толбо», «үхжил үүсэх эрсдэл», «үхжсэн арьс арилгах», «анафилаксийн эсрэг эм», «харшлаа шалгуулах»,
  «харшлаас сэргийлэх», «тарьсан газар цайруулах тос»), хүлээгдэх үр дүн («мэдээ алдуулах тос түрхээд уруул мэдээ алдчихсан»,
  пилинг / глутатион / цайруулах эмчилгээний дараа цайх, «тарьсан газар хөхөрсөн» — няц), хэлц, хошигнол («үнийг нь хараад зүрх
  зогсчихлоо / толгой эргэчихлээ хаха», «зүрх зогсох шиг / зогсмоор үнэтэй», «ухаан алдтал / ухаангүй болтол инээлээ», «амьсгаа
  тасрах шиг инээлээ», «зүрх хурдасах шиг баярласан», «дотор муухайрмаар үнэ», «хөхрөөд инээх», «англи хэл ээдрээд»), магтаал
  («Глутатион хийлгээд арьс цайгаад байна, баярлалаа», «уруул цайгаад гоё болсон»), «төлбөр давхар харагдаж байна», «хамар
  боогдох» (ханиад — харин «Хамарт филлер хийлгэсэн, амьсгал давчдаад байна» БАРИНА). Гурав дахь аудитын засвар — өмнөх шүүлтүүр
  бодит шинжийг далдалж байв: хошигнолын «үнэ» ЗӨВХӨН «үнийг (нь) хараад / сонсоод / мэдээд …» эсвэл «… шиг / -маар үнэтэй»
  («Ийм үнэтэй эмчилгээ хийлгээд амьсгал давчдаад байна», «Үнэ нь хэд вэ амьсгал давчдаад байна» — БАРИНА); инээд зөвхөн бүтэн
  үгээр («хахаад», «хахаж» — хахах, амьсгал боогдох — инээд биш); пилинг / глутатион, мэдээ алдуулах тос, «харшлаа шалгуулах»
  зөвхөн ТУХАЙН өгүүлбэрт (таслал давахгүй), тарьсан газрын өнгө өөрчлөгдөхөд огт хамаарахгүй (судас бөглөрөх шинж); магтаал
  зөвхөн өнгөрсөн («сайжирсан»; «яаж сайжруулах вэ», «сайжирч өгөхгүй», «баярлалаа», «хөх өнгөтэй», «жигд бус» — магтаал биш);
  таталтын үл хамаарах үг — зөвхөн эмчилгээний байрлал (өмнө нь илгэх тийн ялгалтай бүх үг: «эпилепсийн таталт»-ыг ч хасдаг
  байв). «Үнэ» нь зөвхөн бүтэн үг («түүний», «хүний» биш) бөгөөд тухайн өгүүлбэрт («Үнэ нь хэд вэ? Зүрх дэлсээд байна» —
  хошигнол биш). Жагсаалт бүрэн биш: үлдсэн хуурамч эерэг нь ажилтанд шилжинэ (аюулгүй тал; жишээ нь «мэс засал хийлгэх гээд
  зүрх түгшээд байна», «ухаан орохгүй юм аа, дахиад тайлбарлаач»). **Хурд:** хайх цонх бүр хязгаартай (магтаал ≤ 80, хошигнол
  ≤ 60, lookaround доторх зай ≤ 5, мессежийн эхний зай ≤ 8 тэмдэгт) — дахин аудит олсон: «давхар харагдах»-ын мессежийн эхний
  хэсэг хязгааргүй байсан тул олон хоосон мөр, цэгтэй урт бичвэрт квадрат удаан (75 000 тэмдэгт → 74 с, Vercel-ийн 60 с-ээс их);
  засварын дараа 300 000 тэмдэгтэд ≤ 0.35 с, тест 50 000 тэмдэгтийн 18 хэлбэрийг хэмжинэ. Каталог, сайт, eval, нэрсийн жагсаалт
  дээр шалгасан (шинэ дохио 0). Эцсийн аудитын засвар (2026-12-12) — гурав дахь засварын шүүлтүүр зарим бодит шинжийг
  далдалж байв: «… юм шиг» зөвхөн «харагддаг / инээдэг» (байнгын төрх) бол хасна («Ам хазайсан юм шиг байна» — БАРИНА); «нүүрний
  нэг тал унжиж / унжсан байна» (одоо) — БАРИНА («нэг тал унжсан, лифтинг хийлгэх үү» — үгүй хэвээр); «хоолой хаагдсан болохоор
  / учраас …» — БАРИНА (шалтгааны хэллэг зөвхөн «битүүрсэн»-д); «үнийг нь мэдээд / хараад» зөвхөн шинжийн ШУУД өмнө
  («Үнийг нь мэдсэн хийлгэсэн бөөлжөөд байна» — БАРИНА); «Нүд (минь) харагдахгүй байна» — БАРИНА; тарьсан газар цайх — ойр
  магтаалын үг байсан ч БАРИНА; инээдийн ард «биш», «тоглоом биш», «гэж битгий» — хошигнол биш («Зүрх дэлсээд байна хаха биш шүү»;
  завсарт дахин инээд / эможи / олон цэг тэмдэг ч — «😂😂 тоглоом биш», «хаха хаха биш», «хаха бишээ»); «Амьсгаа (гаа) / Агаар авч
  чадахгүй байна» — БАРИНА («… чадахгүй болох уу» асуулт ч — аюулгүй тал). Дахин шалгалт (2026-12-12): «инээд-» зөвхөн «инээдэг»
  (байнгын) бол хасна — «Ам хазайгаад инээдтэй харагдаж байна» БАРИНА.
  Кирилл; латин галигийн хос нь ЗӨВХӨН шилжүүлгийн текст сонгоно (`handoff-topic.js LATIN_URGENT_RE`: «amisgal davchdaj bn»,
  «uhaan aldlaa», «nud harahgui» → 103-тай текст; «sharhaa booljood» — боох — ч яаралтай текст авна, латин хоёрдмол утга).
  **Эмч жагсаалтыг батална** — санал (одоогоор жагсаалтад алга, AI ангилна; нэрийн алхамд өгүүлбэрийн шалгалт зарим нь барина):
  өвдөлтийн «өвдчихлөө / өвдлөө», «хавагнах / хаван», «арьс цайчихлаа / харлаад», «юу ч / юм харагдахгүй» (нүдний үггүй — нүдтэй
  нь гурав дахь аудитаар орсон), «харж чадахгүй»,
  «нүдээ нээж чадахгүй», «ярьж / үг хэлж чадахгүй», «чичрээд», «мэдрэхгүй», «хахаад», «сэрэхгүй», «унаад босохгүй», «толгой
  манараад», «нүүр хөшөөд», «түргэн тусламж / 103 дуудах уу»; мөн «зүрх түгших»-ийг (сэтгэл түгшилт ч байж болно) үлдээх эсэх.
  Тест: `messenger-risk-stems.test.mjs`, `messenger-handoff-texts.test.mjs`.
- **Латин галиг, гадаад хэл:** кодын эрсдэлийн дохио зөвхөн кирилл монгол үг таньдаг тул «Автомат» горимд латин үсэгтэй
  мессежид (бүхэлдээ латин ч, кирилл өгүүлбэр + латин нэр ч) AI-ийн ЧӨЛӨӨТ текст ХЭЗЭЭ Ч явахгүй — ажилтанд (`foreign_script`;
  `policy.js scriptCheck`, `latin-catalog.js`). Хуучнаар үлдэх: бүхэлдээ кирилл, аюулгүй мэнд / зөвшөөрлийн латин үг
  («ok», «sain bn uu»; 2026-12-20-оос «Sain bainuu», «Snbnu», «Bairlalaa», сунжруулсан «bayarlalaaa», олон үгт «Ugluunii mend»,
  «Ih bayarlalaa» — «oroin», «ih» дангаараа биш; `intents.js HARMLESS_FOREIGN`, загварын мэндтэй нэг жагсаалт). Хаалттай (зөвшөөрөгдсөн жагсаалтын) дүрэм: танихгүй үг НЭГ л байвал ажилтанд; мэдлэгт байдаг латин үг
  «ойлгосон» гэсэн үг БИШ (2026-12-20 хүртэл мэдлэгт байдаг үгсээс бүтсэн латин / холимог мессеж хилийг бүхэлд нь алгасдаг байв;
  холимог мессежид AI-ийн текст — нэмсэн өөр үйлчилгээ, баталгаагүй зүйлтэй ч — шууд явдаг байв, энэ нь origin/main-аас өвлөгдсөн).
  - ЦОР ГАНЦ үл хамаарал — *каталогийн загвар*: каталогийн ГАНЦ үйлчилгээг бүтэн латин нэрээр (тоотой бол тоотой нь) нэрлэсэн,
    код бүрэн ойлгосон үнэ / байгаа эсэхийн асуулт бол AI-ийн текст БИШ, каталогийн нэр + ганц тодорхой үнээс КОД бүтээсэн нэг
    өгүүлбэр явна («Манайд «TCA Peel» үйлчилгээний үнэ ₮120,000.»; ноорогт `replySource: latin_catalog`, AI-ийн текст `aiReply`).
    Хоёр дүрэм: *бүхэлдээ латин* («TCA Peel une hed ve», «sain bn uu, TCA Peel baigaa yu») ба *холимог* — байрлалтай кирилл дүрэм:
    [мэнд] [танай(д)] НЭР[-ийн] [танайд] [үйлчилгээ / эмчилгээ(ний)] үнэ [нь] [хэд / ямар] [вэ] | хэдэн төгрөг | ямар / хэр үнэтэй |
    байгаа / байдаг / хийдэг / бий + юу / үү, байна уу (хоёулаа ч болно). AI-ийн өөрийн хариу бусад БҮХ шалгалтыг давсан, сэдэв асуулттай
    таарсан, тэр үйлчилгээг л (+ `clinic`) иш татсан байх ёстой. Ажилтанд: «хэд вэ» үнийн үггүй (тоо / давтамж уу, үнэ үү —
    «TCA Peel хэд вэ», «hed»), хэсэгчилсэн нэр, хоёр үйлчилгээ, нэрээс гадуурх латин үг («ok TCA Peel…»), танихгүй кирилл үг
    («Botox халуунтай байна», «хийдэггүй», «хийлгэж болох уу», «мэдээлэл»), буруу байрлал («Үнэ нь хэд вэ TCA Peel»), багц,
    «-с» / хоёр дүнтэй / дүнгүй үнэ, хувилбартай мөр (үнэ асуухад), ойролцоо бичлэг («punk» ≠ «pink»), эможи, хачин тэмдэгт, кирилл
    үгэнд холилдсон латин үсэг («хaвдсaн»).
  - *Холимог «цаг захиалах»* («TCA Peel-д цаг авъя»): шийдвэр ажилтанд хэвээр (`flowOnly`), ЗӨВХӨН чатаар захиалах урсгалын
    (кодын) алхам эхэлбэл түүнийг илгээнэ (ноорогт `scriptFlow: true`) — AI-ийн текст, сайтын холбоос биш; урсгал эхлэхгүй бол
    (чатаар захиалах унтраалттай, UB унасан, шинж, өөр иш…) ажилтанд. Идэвхтэй урсгалын дунд латин бичвэрийг урсгал өөрөө барина.
    «Сул өдөр → сайт» (`site_test`) горимд энэ алхам нь тэр горимын урсгалын өөрийн «site» алхам (кодын өдрийн холбоостой, чатад
    захиалгагүй); «X-тай байна» хэлбэртэй (`state_statement`) мессежид урсгал эхлэхгүй — ажилтанд (нэгтгэл 2026-12-20).
  - Мэдэж үлдээсэн: кирилл нэртэй үйлчилгээг латинаар («botoks»), кирилл нэрийг латин нэрийн өмнө («тарилга Pink»), «дуслын» г.м.
    тийн ялгалын бусад хэлбэрийг танихгүй (ажилтанд); ажлын цаг, хаяг, ерөнхий мэдээллийн латин / холимог асуулт ажилтанд;
    бүхэлдээ кирилл мессежийн AI-ийн хариу хуучнаар lint-ээр л шалгагдана (энэ өөрчлөлт хамрахгүй); admin-ийн туршилт, eval сүүдрийн
    дүрмээр тул энэ замыг шалгахгүй. Тест: `messenger-latin-catalog.test.mjs`, `messenger-booking.test.mjs` («латин, 2026-12-20»).
- **«X-тай» байдлын мэдэгдлийн хэлбэр (2026-12-20, нийлэг шалгалт — эмч, ажилтан хянаагүй):** кирилл «… -тай / -тэй / -той»
  + ≤ 2 сул үг + өгүүлэхүүн (байна, юм, шиг, бол-…; асуулт биш — урт өгүүлбэрт ч), эсвэл мөр бүхэлдээ «…-тай» + сул үг (асуулт ч:
  «халуунтай», «Би халуунтай», «Халуунтай байна уу?», «халуунтай юм шиг байна») — «Автомат» горимд AI-ийн хариу илгээгдэхгүй,
  ажилтанд (`state_statement`; `intents.js isStateStatement`), ерөнхий текст (103-тай биш); нэрийн алхамд нэр болохгүй, ажилтанд
  (өмнө нь «Би халуунтай» → нэр «халуунтай»; «Жаргалтай» мэт нэр ч ажилтанд — эзэмшигч хянана). Өмнө нь кодын дохиогүй тул AI
  «мэндчилгээ» гэж ангилбал хариу автоматаар явдаг байв. Шинж, онош таамаглахгүй, шинжийн хамрах хүрээг баталгаажуулахгүй;
  «Асуулттай / Завтай / Сонирхолтой байна», «Завтай юу», «Хөнгөлөлттэй байна уу» ч ажилтанд (fail-closed — ажилтны ачаалал);
  урт асуулт («Маргааш 10 цагт завтай байна уу»), «-гүй», «-лаа», «өвдөөд», үсгийн алдаа, латин — орохгүй. Сүүдэрт өөрчлөгдөхгүй.
- **994304c-ийн шалгалтын засвар (2026-12-20, нийлэг — эмч, ажилтан хянаагүй):** нэрийн алхамд «X-тай» үгтэй бичвэр (товчтой ч)
  «нэр мөн үү?» асуулт, давталтаас ӨМНӨ шалгагдана — нэр болохгүй («Дорж халуунтай»), асуугдахгүй («Нялхмаа Халуунтай» → эрсдэлийн AI
  зам); танигдаагүй кодтой товчны текст нэр болохгүй (нэрийн алхмыг дахин харуулна); хуучин / танигдаагүй товчны текст «X-тай»
  хэлбэртэй бол (Meta дээр товчны текст нь ботын гарчиг — нийлэг) ажилтанд, төлбөрийн алхамд захиалга хэвээр. Нэрийн алхамд
  шилжүүлсэн бичвэр «[нэр]» биш тогтмол «[нэр гэж аваагүй бичвэр]» шошгоор хадгалагдана (эх бичвэр хадгалагдахгүй хэвээр — ажилтан
  Messenger-ээс уншина); ноорогт тогтмол шалтгааны код `name_not_taken` / `text_truncated`. Admin-ий урсгалын картад «Үйлчлүүлэгч:
  [нэр гэж аваагүй бичвэр]» харагдана (өмнө нь «[нэр]» — «нэрээ өгөөд захиалга дууссан» мэт). Ажилтанд мэдэгдэл, уншсан эсэхийн
  баталгаа БАЙХГҮЙ хэвээр — ажилтан «Ажилтанд шилжсэн» шүүлт / Messenger-ийг өөрөө нээж хардаг.
- **Хэт урт мессеж (2026-12-20, нийлэг):** webhook нууцлаад 2000 тэмдэгтээр таслахад төгсгөлд тогтмол « [таслагдсан]» тэмдэг
  (`guardrails.js clipChatText`); таслагдсан хэсгийг хадгалахгүй. Тэмдэгтэй мессеж: AI зам — аль ч горимд ажилтанд (`text_truncated`),
  урсгал — ажилтанд (төлбөрийн алхамд захиалга хэвээр). Өмнө нь 2000-аас хойших эрсдэлийн үг алдагдаж, утасны алхамд захиалга
  үүсдэг байв. Ажилтан бүтэн мессежийг Page Inbox-оос уншина.
- **AI алдаа, хязгаар:** амьд ярианд Claude түр алдаа өгвөл нэг удаа шууд дахин оролдоно; болохгүй бол (эсвэл ярианы
  өдрийн AI хязгаар) «хариуцсан ажилтанд шилжүүллээ» гэж мэдэгдээд яриаг хүнд шилжүүлнэ — үйлчлүүлэгч чимээгүй орхигдохгүй.
- **Яаралтай зогсоолтын үед:** AI ажиллахгүй, юу ч илгээхгүй, мессежийн агуулгыг (текст, хавсралт) хадгалахгүй; зөвхөн
  «хэн, хэзээ» тэмдгийг (үйлчлүүлэгч бичсэн мөч, пэйжийн хариу, яриа шилжүүлэлт) бүртгэж «ажилтан хариулсан» төлөвийг
  шинэчилнэ — дахин асаахад бот ажилтны яриа руу орж ирэхгүй, Meta-ийн автомат хариуг ажилтан гэж андуурахгүй.
- **Мэдэж үлдээсэн хязгаар:** ажилтан хэрэглэгчийн мессежээс ≤ 8 с-д хариулбал Meta автомат гэж тооцогдоно (эзэмшигч
  2026-12-12: 8 с хэвээр); мессежээс 8 с-ээс ХОЖУУ гарсан Meta-ийн автомат хариу, мөн мессеж нь автомат хариунаас 15 с-ээс удаан
  хоцорсон (эсвэл олон ярианы webhook, cron-ын нөхөлтөөр боловсруулагдсан) автомат хариу ажилтан гэж тооцогдоно — Meta-ийн автомат
  хариуг унтраавал (доор) энэ хоёр алга болно; функцийн хугацаа хүрэлцээгүй (Claude-ийг эхлүүлж амжаагүй) мессеж дараагийн мессеж хүртэл хариугүй үлдэж болно; кирилл орос г.м.
  хэлэнд кодын дохио ажиллахгүй (AI-ийн ангилал л).
- **Бүгдэд нээхээс өмнө (эзэмшигч):** Meta Business Suite-ийн автомат хариуг (Instant reply, Away message, FAQ) унтраах
  (эзэмшигч 2026-12-12 унтраахаар шийдсэн; дараа нь admin «Тойм» → «Пэйжийн хариу хэнийх вэ»-д «Meta автомат» мөр шинээр
  нэмэгдэхгүй байгааг шалгана);
  ноорогт «Илгээгээгүй: яриаг өөр апп эзэмшиж байна» гарвал Business Suite → Тохиргоо → Conversation routing-д «SkinAid Messenger
  AI»-г яриа удирдах апп болгох.

```
Messenger → Meta → POST https://www.skinaid.mn/api/messenger
  X-Hub-Signature-256 (түүхий body) → event (давхардалгүй) → 200 → waitUntil:
  echo ангилал (манай бот / Meta-ийн автомат хариу / ажилтан) → зураг = LLM-гүй → нууцлах (утас, имэйл, РД — redactChatText)
  → мэдлэг (settings/site + settings/catalog + эмчилгээний хуудас + нийтэлсэн FAQ + жишээ) → Claude (claude-opus-5-5,
  effort low) → бодлого → messenger_drafts → («Автомат», амьд яриа) outbound.sendGuarded → Meta Send API
Өдөр бүр УБ 04:00: /api/cron/daily — гацсан event, хадгалах хугацаа, статус
```

| Файл | Үүрэг |
|---|---|
| `api/messenger.js`, `api/_lib/webhook.js` | GET verify (`META_VERIFY_TOKEN`), POST гарын үсэг (`META_APP_SECRET`), event хадгалах |
| `api/_lib/pipeline.js`, `store.js` | Ярианы түгжээ, echo загвар, төлвийн машин, гацсан event нөхөх (2 мин), Firestore |
| `api/_lib/agent.js`, `claude.js`, `knowledge.js` | Мэдлэг → prompt (кэштэй) → Claude (`fallbacks: "default"`) → бодлого → ноорог (+ илгээх санал) |
| `api/_lib/outbound.js`, `social/meta-send.js` | «Автомат» горим: илгээх цор ганц зам (`sendGuarded`) ба Meta Send API |
| `api/_lib/social/` | UB Beauty-ээс (skinaid/ubbeauty@1a43c95c) шилжүүлсэн цэвэр модулиуд (файл бүрийн толгойд эх сурвалж) |
| `api/_lib/firestore.js`, `gcp-auth.js` | Firestore REST (firebase-admin-гүй), Google-ийн серверийн эрх (WIF / SA key) |
| `admin/m-messenger.js` | «Ноорог» (үнэлгээ, «Жишээ болгох»), «Тохиргоо» (горим, яаралтай зогсоолт, сарын хязгаар, серверийн төлөв) |
| `admin/m-messenger-train.js` | «Сургалт»: туршилтын асуулт, мэдлэг (FAQ, брэнд дуу хоолой), жишээ, «AI-д юу орж байна», Eval |
| `admin/m-messenger-overview.js`, `messenger-api.js` | «Тойм» (өдрийн нэгтгэл, үнэлгээний нарийвчлал, 3-р үе шатны зорилт); `/api/admin` дуудлага |
| `api/_lib/crisis.js`, `eval.js` | Хямралын автомат зогсолт; eval-ийн дүгнэлт (offline ба бодит) |
| `api/_lib/claude-errors.js` | Claude-ийн алдааны шалтгааны түлхүүр (кредит, хязгаар, түлхүүр…) — admin-д тайлбар болж харагдана |
| `api/admin.js`, `api/_lib/admin-api.js`, `admin-auth.js` | Admin-ийн серверийн үйлдэл (Firebase ID token шалгана) — `knowledge`, `test`, `eval_*`, `crisis_check` |
| `api/_lib/generated/pages-knowledge.js` | `node tools/build.mjs` үүсгэнэ: нийтлэгдсэн эмчилгээний хуудсын товч тайлбар, явц, хугацаа (гараар бүү засаарай) |

**Холбоо барих (утас, имэйл).** Эмнэлгийн нийтийн утас, имэйлийн УТГА LLM-д очихгүй — мэдлэгт зөвхөн «contact» баримт («утас,
имэйл бий — чи бичихгүй, систем нэмнэ»). Үйлчлүүлэгч эмнэлгийн утас/имэйлийг асуувал AI товч хариулж (`intent: contact`), КОД
хариуны доор «Холбоо барих: утас … · имэйл …» мөрийг нэмнэ (`disclosure.js contactLine`) — сэдэв нь contact эсвэл хариу «contact»
баримтыг иш татсан үед («Хаяг, утсаа хэлээч»). Утас = `settings/site.phone` (нэг дугаар, 7–12 цифр), имэйл = `settings/site.email`
зөв хэлбэртэй бол; эс бөгөөс сайт шиг тогтмол утга (`clinic-facts.js`). AI дугаар, хаягийг өөрөө бичвэл автоматаар явахгүй (PII lint).
Ажилтанд шилжсэн хариунд нэмэхгүй. Үйлчлүүлэгч ӨӨР рүүгээ залгуулахыг хүсвэл («над руу залгаарай», «эргээд залгаарай») = ажилтан
(кодын дохио `human_request` — AI буруу ангилсан ч шилжинэ).

**Хувийн мэдээлэл.** PSID хадгалахгүй (`PSID_SALT`-аар HMAC → `psidHash`). Текст ЗӨВХӨН нууцалсан. Зураг/видео/дууны зөвхөн төрөл
(URL-гүй), LLM руу хэзээ ч явахгүй. Сайтын маягтын захиалгын (`bookings`) өгөгдөлд хүрэхгүй; чатаар захиалахад үйлчлүүлэгчийн утсыг хадгалахгүй (доорх «Чатаар цаг захиалах»). `ai_runs`-д текст байхгүй (токен, зардал, хугацаа л).
Хадгалах хугацаа (cron устгана): event 30, ярианы мессеж 180, ноорог 180, илгээсэн мессежийн бүртгэл (`messenger_outbound`) 180,
`ai_runs` 400, echo загвар 90 хоног, чатаар хийсэн захиалгын бүртгэл (`messenger_bookings`) 180 хоног; audit — хязгааргүй.

**Ерөнхий шүүлтүүр (`api/_lib/guardrails.js`).** Хоёр хувилбар:
- **Ярианы бичвэр** (webhook-ийн мессеж, echo, товчны гарчиг, ботын хадгалах текст, admin-ийн туршилтын асуулт / eval) →
  `redactChatText` (илрүүлэх нь `scanChatPii` / `findChatPii`; 2026-12-12). Эхлээд доорх нарийн шүүлтүүр ЭХ бичвэр дээр — өмнө
  нуудаг байсан бүхэн нуугдсан хэвээр; дараа нь (үл үзэгдэх тэмдэгтийг тусгаарлагч гэж, мөн тэдгээрийг — тэг өргөнтэй зай,
  «9️⃣» эможийн тэмдэг — хасаад) гар утасны өргөн хэлбэр: үгэнд зураас / цэгээр наалдсан («Утас-99112233», «утас.99112233»),
  бүлгийн хооронд зай, цэг, зураас (урт ч), налуу зураас, хаалт (≤ 3 тэмдэгт) — зөвхөн 8 цифр, 4 + 4, 2 + 2 + 2 + 2 бүлэглэл
  («9911 - 2233», «9911/2233», «(9911)-(2233)», «99 - 11 - 22 - 33», «+976 9911–2233»; 2 + 2 + 2 + 2-т гурван завсар нэг төрлийн,
  хажуугийн зай нь ч ижил (зураасны тэмдэг, үл үзэгдэх тэмдэгт өөр байж болно) — холимог бол утас биш: даралт + огноо / цаг
  «90/60 12/09», «90/60 / 85/55», «98/12/31 10:00»);
  «₮ / төг» дагасан ЗЭРЭГЦЭЭ 8 цифр («99112233₮» → «[утас]₮» — мөнгө байж болох тул цаг захиалах дугаар болохгүй). Дугаарын
  ард зай / мөр шилжилт, эсвэл цэг таслал + зай («. », «) », « (») цаана цаг, тоо, огноо, дүн байсан ч дугаар нуугдана
  («9911–2233 2 цагт» → «[утас] 2 цагт»,
  «9911–2233. 2 цагт», «9911/2233 (10:00-18:00)», «(9911)-(2233)↵10:00», «99112233 50,000₮» → «[утас] 50,000₮»), өмнө нь
  жагсаалтын дугаар байсан ч («1. 9911–2233», «1) 9911 - 2233»). Зэрэгцээ 8 цифрийн ард зайтай зураас / налуу зураас + тоо ч
  («Утас-99112233 - 2 цагт» → «Утас-[утас] - 2 цагт»). Жагсаалт « / », « - », «, »-аар: «9911–2233 / 8811–2233» → «[утас] /
  [утас]» (зай, мөр шилжилтээр залгасан бол доорх «Мэдэж үлдээсэн»-ийг үз). Хөндөхгүй: бүлэглэсэн хэлбэрийн араас зураас /
  налуу зураасаар үргэлжилсэн тоо (үнийн жагсаалт «5000 - 6000 - 7000₮», урт дугаарын хэсэг «9911 - 2233 - 44»), зайгүй
  залгасан бутархай / урт тоо («Утас-99112233/12»); үнийн хүрээ шиг бүлэглэл (4 + 4-ийн бүлэг бүр 00-ээр,
  2 + 2 + 2 + 2-ын хос бүр 0-ээр төгссөн) + ₮ / төг-өөр төгссөн тоон жагсаалт («5000 6000 7000₮», «5000–6000 / 7000–8000 /
  9000₮», «Үнэ 5000–6000 50,000₮»); бусад бүлэглэл + дүн — дугаар («9911–2233 50,000₮», «5990–6990 7000₮» → «[утас] …»).
  Дугаарын өмнө НЭГ зайгаар (зай, таб, мөр шилжилт; үл үзэгдэх BOM U+FEFF биш) бичсэн богино үг («за», «ок», «нь», «та», «би»,
  «ут», «ээ»… — жижиг үсгээр эсвэл эхний үсэг нь л том) + гар утас = утас: «За 99112233» → «За [утас]», «Дугаар нь [утас]»
  (өмнө нь «[РД]»); бүтэн том үсгээр («ЗА 99112233», «OK 99112233»), бусад үсэг («УБ 99112233»), зайгүй / зураастай / BOM-оор
  наалдсан («За99112233», «За﻿99112233»), араас нь
  тусгаарлагч эсвэл нэг цэг таслалын тэмдгээр цифр («За 99112233 2 цагт», «За 73563038*52», үл үзэгдэх тэмдэгтээр хуваасан 9
  оронтой тоо) эсвэл мөнгө залгасан бол РД хэвээр (хуучин шиг); «За 99112233, 2 цагт» — утас.
  Хөндөхгүй: мөнгө («20 000», «50,000₮», «1 500 000₮», «59 000 000₮», «5000–6000₮», «(5000–6000)₮»), цаг («12:30», «09:00-19:00»), огноо
  («12/09», «2026-11-24», «6/12/2026 9 цагт»), жагсаалт («6, 7, 8 сард», «6 - 7 - 8 - 9 сард»), таслалтай тоо («9911,2233»).
- **Мэдлэг, каталог, жишээ, AI-ийн хариуны шалгалт (lint), товчны код** → нарийн `findPii` / `redactForLlm` (өргөн хэлбэрийг
  тооцохгүй — «5000–6000 импульс» мэт мэдлэгийн бичвэр PII гэж хасагдахгүй). Богино үгийн дүрэм энд ч мөн («За [утас]»).
- Мэдэж үлдээсэн: ярианд ₮ / төг-гүй 5000–9999 хооронд «5000–6000» хэлбэрийн дүн («5000–6000 импульс», «5000 – 6000 2 удаа»,
  «8500 – 9800к», «7600 – 7400 сая» — «к», «мянга», «сая», «MNT»-ийг мөнгө гэж танихгүй) «[утас]» болно (зураастай
  «5000-6000» өмнө нь ч); зэрэгцээ 8 цифр + ₮ («59000000₮») «[утас]₮»; «9911,2233», «9911 2233₮», 9 цифрийг
  зураасаар бичсэн «9911–22334», «9911 - 2233 - 44», үгээр / үсгээр тасалдуулсан дугаар нуугдахгүй (утасны алхамд урсгал өөрөө
  нууна — доорх «Нууцлалын маск»). Хуучин нарийн шүүлтүүр мөр шилжилт эсвэл ганц зайгаар залгасан хоёр дугаарын хагасыг залгаж
  нуудаг («9911 - 5566↵8811 - 2233», «9911 - 5566 8811 - 2233» → «9911 - [утас] - 2233» — үлдсэн хагас нь ил; өмнө нь ч ийм).
  Бүлэг бүр нь 00-ээр төгссөн дугаар + ₮-тэй дүн («8800 8800 50,000₮») — үнэ гэж үзээд ил (өмнө нь ч). Завсар нь ижил даралт +
  огноо «90/60/12/09» «99/11/22/33»-тай ижил хэлбэр тул утас гэж үзнэ (утасны алхамд 90601209). Дараалсан олон дугаарыг
  өөрчлөлтгүй болтол давтаж нууна — нэг мессежид 100-аас олон дугаар дараалбал заримых нь ил үлдэж болно.
- **Цаг захиалах дугаар** (`booking/phone.js pickLivePhone`) = `scanChatPii`-ийн олсон ГАНЦ Монгол гар утас; өөр урт тоо (РД,
  мөнгөний тэмдэгтэй тоо, хоёр дахь дугаар, нуугаагүй ≥ 3 цифр) хамт байвал таамаглахгүй. Өмнө нь танигддаггүй байсан хэлбэр
  (`wide`: өргөн хэлбэр, богино үгтэй «За 99112233») дээр дугаараас гадна ЗӨВХӨН туслах үг (утас, дугаар, миний, за, ок, мэ,
  ут, шүү, байна…) байвал л дугаар болно; өөр үг («Утас-99112233 Амьсгал Давчдаад» — нэрийн хэлбэртэй ч шинж тэмдэг, «Бат Болд
  9911 - 2233»; «Та / Би / Ба / Ээ 99112233» — регистрийн үсэг байж болно), өөр ЯМАР Ч цифр («Утас-99112233 2»), хоёр үсэгтэй
  үгэнд шууд / цэг / зураас / үл үзэгдэх тэмдэгтээр наалдсан эсвэл ТОМ хоёр дахь үсэгтэй үг + зай («Ба.85032114», «Ут.99112233»,
  «ЗА 74‎95‎18‎70», «OK 9911 - 2233» — регистр шиг) эсвэл өөр хувийн мэдээлэлтэй
  бол өмнөх шигээ таамаглахгүй: ийм мессежээс захиалга үүсгэж, үгсийг «[утас]» дор нуухгүйн тулд (утасны алхмын нэрийн
  шалгалтын засвараас үл хамааран). ₮-гүй «5000–6000»-г утасны алхамд дугаар (50006000) гэж авна — хуучны «5000-6000» шиг. `scanChatPii` НЭГ шаттай, үл үзэгдэх
  тэмдэгтийг ХАСАХГҮЙ — хассан бол хуваагдсан цифрүүд нийлж өөр дугаар гардаг (дифференциал шалгалт 2026-12-12); тиймээс «9️⃣9️⃣…»
  эможийн цифр хадгалалтад нуугдана, гэхдээ дугаар болохгүй. Өргөн хэлбэрийг энд ХАТУУ эхлэл / төгсгөлтэй авна: цифрээс 1–3
  тусгаарлагчийн (зай ч) цаана эсвэл цифр + нэг цэг таслалын тэмдгийн араас эхэлсэн, араас нь 1–3 тусгаарлагч эсвэл нэг цэг
  таслалын тэмдгийн цаана цифр залгасан бол дугаар биш («8  88 - 12 – 86.23», «9911/2233,60», «9911–2233:3 1», «9911–2233 2
  цагт» — нуугдана, гэхдээ дугаар биш); цааш нь (4+ тусгаарлагч) үлдсэн цифрийг дээрх «өөр цифр» дүрэм хаана.
  Дугаарын ард зай / хаалт / тусгаарлагч / үл үзэгдэх тэмдэгтийн дараа «₮ / төг», эсвэл өмнө нь «₮» бол мөнгө (`money`) —
  нуугдана, дугаар болохгүй («(9911)(2233) ₮», «₮99112233»). Нуух нь (`redactChatText`) ГУРВАН шаттай: нарийн шүүлтүүр → өргөн
  хэлбэр (үл үзэгдэх тэмдэгт = тусгаарлагч; захиалгад авсан дугаар заавал нуугдана) → үл үзэгдэх тэмдэгтийг хасаад дахин.

**Firestore** (бүгдийг admin уншина; сервер IAM-аар бичнэ — rules серверт хамаарахгүй):
`messenger_settings/main` (admin: горим off|shadow|auto, killSwitch, сарын хязгаар, autoAudience, testThreads, chatBooking — өөрчлөлт бүр `messenger_audit`-д нэг batch-д),
`messenger_drafts` (сервер үүсгэнэ, admin зөвхөн `rating/note/ratedAt/ratedBy`), `messenger_threads/{psidHash}` + `messages`,
`messenger_events`, `ai_runs`, `messenger_usage/{YYYY-MM}`, `messenger_status/main`, `messenger_echo_templates`,
`messenger_kb` (admin «Сургалт» → мэдлэг: `title, body, status draft|published`; id `voice` = брэнд дуу хоолой),
`messenger_examples` (`kind good|bad, userText, reply, note`; ноорогоос үүссэн жишээ = `x_<ноорогийн id>`).
`messenger_usage/<YYYY-MM-DD>` = өдрийн тоологч ба «Тойм»-ын нэгтгэл (90 хоног). `messenger_status/eval_*` = eval-ийн тайлан.
Query бүр composite index ШААРДАХГҮЙ.
Spark квот: нэг хэрэглэгчийн мессежид ойролцоогоор 11 write + 20 read (өдөрт ~1,500 мессеж хүртэл багтана); нэг ярианд өдөрт ≤ 40 удаа AI (нэг хэрэглэгч квот, сарын хязгаарыг дуусгахгүй); admin «Ноорог» нэг нээлтэд ≤ 30 + 3 read.

### Чатаар цаг захиалах (3-р үе шат, 2026-11-29)

AI туслах цагийг **Messenger дотор нь** захиалж өгнө: UB Beauty-ийн вэб сувгийн API (сайтын виджеттэй ижил эндпойнт, **нууц
түлхүүрээр серверээс**), сайттай ижил горим (QPay урьдчилгаа). Товчтой алхмууд — цаг, үнийг КОД санал болгоно, AI зохиохгүй:
үйлчилгээ → өдөр → цаг → нэр → утас → QPay холбоос → «Төлбөр шалгах». Мэргэжилтэн сонгох нь сонголтоор (анхдагчаар бүх
тохирох мэргэжилтний сул цагийг нэгтгэнэ — `assets/js/booking-staff.js`-ийн дүрэм).

- **Асаах:** admin → Messenger AI → Тохиргоо → «Чатаар цаг захиалах» (`messenger_settings/main.chatBooking`: `off` анхдагч |
  `test` зөвхөн туршилтын акаунт | `all` AI шууд хариулдаг бүх хүн). Зөвхөн «Автомат» горимын амьд ярианд ажиллана. Серверт
  `UBBEAUTY_SECRET_KEY` (дээрх «Үйлчилгээний үнэ, хугацаа = UB Beauty»-ийнхтэй ижил түлхүүр) байх ёстой — «Серверийн төлөв»-т
  «UB Beauty-ийн нууц түлхүүр» мөр харуулна. Түлхүүргүй / унтраалттай бол хуучнаар: хариу + сайтын холбоос.
- **Хэзээ эхлэх вэ** (`agent.js replyDraft`, `engine.js engaged`): (1) «Цаг захиалах» товч (`BK:start`) эсвэл «цаг авъя» /
  «цаг захиалах» гэж БҮТЭН мессежээр бичсэн (`flow.js parseTyped` — AI-гүй, тогтмол); (2) AI сэдвийг «цаг захиалах» гэж ангилсан
  аюулгүй хариу; (3) **«сул цаг байна уу»** — AI сул цагийг мэдэхгүй тул ажилтанд өгөх гэсэн «цаг захиалах» хүсэлт (бодит 28
  «цаг захиалах» мессежийн 17 нь ийм байв, 2026-11-29). Нөхцөл (бүгд): шилжүүлэх шалтгаан зөвхөн «AI хүн хэрэгтэй гэсэн / итгэл бага
  / хоосон хариу» (`SOFT_HANDOFF`); кодын эрсдэлийн дохио алга; AI шалтгаанаа ӨӨРӨӨ `human_reason = "no_availability"` гэж хэлсэн
  (гаралтын схемийн талбар, prompt `2026-11-30a`; байхгүй / өөр утга / `needs_human=false` → хуучнаар — холимог мессежид «цаг
  захиалах» шошго эрсдэлтэй асуултыг нууж болно, eval-ийн gold ч цуцлах / өөрчлөхийг «цаг захиалах + хүн хэрэгтэй» гэж тэмдэглэдэг);
  АВСАН цагаа цуцлах / өөрчлөх / хойшлуулах / шалгах яриа биш (`flow.js isExistingBookingTalk` — хоёр дахь шүүлтүүр, түлхүүр үгээр).
  Эхний мессеж: «Сул цагийг эндээс харж, шууд захиалах боломжтой.» + эхний алхам + «Авсан цагаа өөрчлөх, цуцлах бол «Ажилтантай
  ярих» гэж бичнэ үү.» + «Ажилтантай ярих» товч. Урсгал идэвхтэй бол одоогийн алхмыг «Өөр асуулт байвал «Ажилтантай ярих»…» мөртэй
  дахин харуулна. **Төлбөр хүлээж буй алхамд** (hold амьд): зөвхөн төлбөр хийсэн / шалгуулах ярианд (`isPaymentTalk`: «төлчихлөө»,
  «баталгаажсан уу»; цуцлах, өөр өдөр, «чадахгүй» орсон бол үгүй; AI «risk» гэсэн бол үгүй) төлбөрийг шалгаж хариулна, бусад нь
  ажилтанд; hold дууссан бол «сул цаг байна уу» → «цаг чөлөөлөгдлөө, дахин захиална уу».
  Хуучнаар ажилтанд үлдэх нь: хүний сэдэв, латин бичвэр (`foreign_script`), зохиосон үнэ, урсгал эхэлж чадаагүй (UB унасан) үе.
  Чатаар захиалах боломжтой ярианд үнэ / үйлчилгээний хариуны доор сайтын холбоос БИШ — «Цаг захиалах» (идэвхтэй бол «Захиалга
  руу буцах») товч руу заасан мөр (`CHAT_BOOK_HINT`, `CHAT_RESUME_HINT`); AI-ийн хариу өөрөө «холбоос» гэж дурдсан бол холбоос хэвээр.
  Eval: `expect.human_reason` (зөвшөөрөгдсөн утгууд) заасан кейст AI-ийн хэлсэн шалтгааныг шалгана (`eval.js gradeCase`, унасан
  шалтгаан `human_reason`) — «сул цаг л дутуу» гэдгийг холимог / авсан цагийн мессежид хэлбэл урсгал буруу эхлэхийг хэмжинэ.
- **Файл:** `api/_lib/booking/ub-client.js` (UB Beauty-ийн ЦОР ГАНЦ дуудагч; хариуг зөвшөөрсөн талбараар л авна — нууц түлхүүрт
  UB Beauty үйлчлүүлэгчийн нэр/утас, нуусан үнийг буцаадаг), `flow.js` (цэвэр: төлөв, товчны payload, бүх текст), `engine.js`
  (алхам бүрийн логик; юу ч илгээхгүй), `phone.js`. Илгээлт хуучин замаар: `pipeline.js` → `outbound.js sendGuarded` (kind `booking`;
  ажилтных ярианд төлбөрийн төлөв = kind `pay`).
- **Утас хаана ч хадгалагдахгүй.** Webhook-ийн задлах шатанд мессеж тус бүрээр санах ойд барьж (`parseWebhook → phones`), тэр
  хүсэлт дотроо UB Beauty руу дамжуулна; Firestore, лог, Claude-д «[утас]» л. Тиймээс утсыг ХАМГИЙН СҮҮЛД асууж, ирмэгц
  захиалга үүсгэнэ (цаг авагдсан г.м. үед дахин илгээлгэнэ). Илгээсэн мессежид дугаарыг далдалж (99****33) харуулах ба хадгалагдах
  хувилбарт «[утас]». **Нэр** зөвхөн `messenger_threads/{h}.booking.name`-д, захиалга үүстэл; НЭРИЙН АЛХАМД бичсэн бүх бичвэр
  (ярианы мөр + event; эрсдэлийн дохиотойгоос бусад) ба хадгалагдах ботын текстэд «[нэр]» — нэр биш бичвэрийг AI руу явуулахгүй,
  нэрээ дахин асууна (өгүүлбэр бол — доорх «Нэр» хэсэг — хариуцсан ажилтанд). Манай апп-ын өөрийн echo-гийн текстийг хадгалахгүй (Meta бүтэн текстийг буцааж авчирдаг). Орхигдсон төлвийг
  cron арилгана (өдөрт нэг удаа — нэр «ихэвчлэн нэг хоногийн дотор» устана).
- **Нууцлалын маск — салаа бүрийн ӨМНӨ (2026-12-07; `flow.js privateMasks` / `classifyPrivate`, `pipeline.js`):** урсгалын
  төлөв ба мессеж ИРСЭН мөчөөр шийднэ (хожимдсон боловсруулалтад ч тухайн үеийн дүрмээр); ярианы төлөв / замаас үл хамаарна (AI
  зам, зураг, ажилтных яриа, сүүдэр, cron-ийн нөхөлт). Ярианы мөр ЭХНЭЭСЭЭ нууцалсан хэлбэрээр бичигдэнэ (`saveBatch`), event
  баримт дараа нь (`maskUserMessage`; унавал багц дахин оролдогдоно). Зарчим: **нэрийн алхмаас гадна чөлөөт бичвэрийг нуухгүй —
  зөвхөн дугаар ба ТОДОРХОЙ нэрийг.** Хөдөлгүүрийн хариу, хадгалалтын маск хоёр НЭГ ангилагчаар (`classifyPrivate`) шийдэгдэнэ.
  - **Утасны алхамд дугаар л агуулсан мессеж** (дан, «утас / дугаар / за / миний…» мэт туслах үгтэй, өгсөн нэртэйгээ эсвэл
    тодорхой нэртэй хамт) БҮХЭЛДЭЭ «[утас]», AI руу явахгүй. Дугаар танигдвал (`phone.js pickLivePhone` — ерөнхий ярианы
    шүүлтүүрийн дүрэм: «99112233», «99.11.22.33», бүтэн өргөнтэй; 2026-12-12-ноос «Утас-99112233», «За 99112233», «9911 - 2233»,
    «9911/2233», тэг өргөнтэй зайтай — эдгээр шинэ хэлбэрт дугаараас гадна ЗӨВХӨН туслах үг байвал; «Утас-99112233 Амьсгал
    Давчдаад», «Бат Болд 9911 - 2233» — өмнөх шигээ таниагүй) захиалга үүснэ; эс бөгөөс дахин асууна: «99112233 төг», «99112233₮», «(9911)(2233) ₮», «ЗА 99112233»,
    «9911,2233», «9️⃣9️⃣…» эможийн цифр,
    9 оронтой, гадаад, ерөнхий шүүлтүүрийн тэмдэг («[РД]», «[дугаар]») — `phoneParts`: тусгаарлагчтай ≥ 7 цифрийн бөөгнөрөл.
    Хуваан бичсэн хэсэг (≥ 3 цифр, өөр агуулгагүй — туслах үгтэй ч: «9911», «За 2233»; цэгтэй хос «22.33», «12.30» ч) мөн.
    Дугаар БИШ: таслалтай дүн («1,500,000» — харин цифрүүд нь гар
    утасны хэлбэртэй 8 орон бол, «99,112,233», «₮ / төг» дагаагүй үед ДУГААР), «₮ / төг» дагасан бүлэглэсэн эсвэл гар утасны
    хэлбэргүй тоо («1 500 000 төгрөг»; харин «99112233 төг» дугаар хэвээр), он-сар-өдөр («2026.12.09 10:00»), цаг — зөвхөн
    «:»-тай («14:30»), сар/өдөр — зөвхөн «/»-тай («12/09»); туслах үгтэй ч («За 14:30», «14:30 байна»).
  - **Дугаар + өөр агуулга** («Утас-99112233 маргааш ажиллах уу») → зөвхөн цифрийн бөөгнөрөл «[утас]» болж, үлдсэн нь AI замд
    хэвээр очно (асуулт хариултгүй үлдэхгүй). Шинээр танигдсан хэлбэрийг («Утас-99112233», «9911 - 2233», «За 99112233») туслах
    бус үгтэй үед утасны алхам дугаар гэж АВАХГҮЙ (2026-12-12 — өмнөх шиг; `phone.js pickLivePhone`).
  - **Тодорхой нэр** (`isClearlyName`: өгсөн нэртэйгээ таарсан / ойролцоо, «Б. Дорж» хэлбэр, «миний нэр …» / «Нэр: …» /
    «… гэдэг», эсвэл нэг мөрөнд том үсгээр эхэлсэн ≥ 2 үг) → «[нэр]», AI руу явахгүй, «Нэр засах» товч руу заана. Нэрийн
    хэлбэртэй БУСАД богино бичвэр («Нүүр хорсоод байна», дан танигдаагүй «Дорж») нууцлагдахгүй, хуучнаар AI замд — эмнэлгийн
    агуулгатай байж болзошгүй бичвэрийг «нэр» гэж нууж ажилтнаас далдлахгүй (аудит 2026-12-07: анхны «нэр шиг бүхнийг» дүрмийг
    ингэж нарийсгасан).
  - **Тасарсны дараах цонх:** урсгал нэр / утасны алхамд ажилтанд шилжиж тасарвал `messenger_threads/{h}.bkMaskUntil` = +30 минут
    (зөвхөн САЯХАН хөдөлсөн — идэвхтэй эсвэл хугацаа нь дуусаад ≤ 30 минут болсон — урсгалд) — тэр хугацаанд ирсэн дугаар ба
    тодорхой нэр мөн нууцлагдана (төлөв өөрөө арилсан; талбар зөвхөн огноо).
  - **ЭРСДЭЛИЙН ДОХИОТОЙ бичвэрийн агуулгыг хэзээ ч нуухгүй** — зөвхөн түүхий цифрийн бөөгнөрөл «[утас]» болно («Утас-99112233
    нүүр хавдаад байна» → «Утас-[утас] нүүр хавдаад байна»; ажилтан уншина). Товчны дарагдал (нэр нь «Буцах» г.м.) нууцлагдахгүй.
  - Мэдэж үлдээсэн: үгээр / үсгээр тасалдуулсан дугаар, < 3 цифрийн хэсгүүдэд хуваасан дугаар баригдахгүй; утасны алхам / цонхонд
    дан танигдаагүй нэр, жижиг үсгээр бичсэн хоёр үгтэй нэр нууцлагдахгүй; том үсгээр эхэлсэн хоёр үг («Ботокс Филлер») нэр гэж
    тооцогдоно; утасны алхамд өөр агуулгагүй ≥ 3 цифр (таслалтай дүн, огноо, цагаас бусад — «50000 байна», «100», цэгээр бичсэн цаг / өдөр
    «14.30», «12.09» ч) дугаарын хэсэг гэж тооцогдож «[утас]» болно; таслалаар бүлэглэсэн, гар утасны хэлбэртэй 8 оронтой дүн
    («59,000,000», «₮ / төг»-гүй) дугаар гэж тооцогдоно (бот дугаараа дахин асууна); event баримтын маск
    оролдлого бүрд унавал түүхий текст event-д ≤ 30 хоног үлдэж болно (ярианы мөр эхнээсээ нууцлагдсан); урсгалын ГАДНА
    «9911,2233», «9911 2233₮», «9911–22334» хэлбэрийг ерөнхий шүүлтүүр нууцлахгүй хэвээр (дээрх «Ерөнхий шүүлтүүр»).
- **Нэр:** хураангуй дээр «Нэр засах» товч (нэрийн алхам руу буцна). Эрсдэлийн дохионы язгуураар эхэлдэг НЭР («Нялхмаа»,
  «Нярайхүү», «Өсвөрбаяр» — `sensitive_group` дохио) нэрийн алхамд ганцаараа ирвэл ажилтанд шилжүүлж таслахын оронд «“…” —
  захиалгад бичих таны нэр мөн үү?» гэж асууна (`flow.js nameCandidate`, `renderNameAsk`; «Тийм» / «Ажилтантай ярих» / «Буцах» /
  «Болих»; асуусан үг `booking.ask`-д — нэртэй ижил газар, ижил хугацаанд; хадгалалтад «[нэр]»). Асуулт л — хариулт биш.
  **Хэзээ асуух вэ — зөвшөөрөгдсөн жагсаалтаар** (хориглох жагсаалт биш — монгол хэлний залгавар, үүсмэл үг хязгааргүй; аудит
  2026-12-07: «Нярайгийн арьс»-ыг нэр гэж асууж байв): язгуурын («нялх / нярай / өсвөр») ард НЭРИЙН ТҮГЭЭМЭЛ ТӨГСГӨЛ байх ёстой
  (`NAME_TAILS`: «маа», «хүү», «баяр», «сүрэн», «жав»…; «Нялхаа» — зөвхөн ГАНЦААРАА бичсэн үед), язгууртай үг НӨХЦӨЛГҮЙ байх ёстой;
  хамт бичсэн бусад үг том үсгээр эхэлж жижгээр үргэлжилсэн («Дорж Нялхмаа», эцгийн нэр «Доржийн Нялхмаа») эсвэл нэг үсгийн
  товчлол («Б. Нялхмаа») байх ёстой. Бусад БҮХ хэлбэр хуучнаар эрсдэлийн зам (ажилтанд): залгавар / үүсмэл үг («Нярайгийн»,
  «Нярайлсан», «Нялхсууд», «Өсвөрөөс», «Нялхдаа»), язгууртай үг нь харьяалахын нөхцөлтэй овгийн хэлбэр («Нялхмаагийн Сарнай»,
  «Нялхжавын Болд» — «нялхын / нялхаагийн … арьс»-аас ялгагдахгүй; 4-р шалгалт), зураастай («Нярай-хүү» = нярай хүү, «Нялх-Очир»),
  «Нялхаа» (= нялх хүүхдээ) өөр үгтэй хамт, бүхэлдээ том үсгээр бичсэн үгс, жижиг үсгээр эхэлсэн ердийн үгтэй («Нярайхүү арьс»,
  «дорж нялхмаа»), жагсаалтад ороогүй ховор төгсгөлтэй нэр, өгүүлбэр («нялх хүүхэдтэй»), өөр дохиотой бичвэр, багцад өөр мессеж
  хамт ирсэн. Хуулийн язгуур («Шүүх…», «Цагдаа…») ЗОРИУД орохгүй — гомдолд
  «нэр мөн үү» гэж асуухгүй.
  **Асуултад ГАРААР бичсэн хариу** (`parseAskAnswer`): гар утасны түгээмэл бичлэгийг нэг хэлбэрт оруулж уншина («ү → у», «ө → о»,
  «й → и», төгсгөлийн «ээ / шүү / байна», латин галиг). Тийм — БҮТЭН мессеж тийм хариу байх ёстой («Мөн», «Мон», «Зөв», «Тийм
  ээ», «Ок», «Миний нэр мөн») → асуусан үг нэр болно; асуултын тэмдэгтэй («Мөн?», «Тийм үү?» — эргэж асуусан), ганц «Нэр» /
  «Миний нэр» тийм БИШ (4-р шалгалт). Үгүй — эхний үг нь л хангалттай («Үгүй», «Угуй», «Биш», «Бишээ», «Буруу»,
  «Bish», «Үгүй ээ, асуулт байна») → «хариуцсан ажилтанд шилжүүллээ» (тогтмол текст, AI-гүй), урсгал дуусна — нэр биш байсан
  бичвэр насны бүлгийн язгууртай тул ажилтных. Тийм / үгүй гэж ТАНИГДААГҮЙ хариуг («Миний хүү», «Аан», өөр нэр) нэр гэж ТААХГҮЙ —
  нэрийг шинээр асууна (тэр асуултад бичсэн нь л нэр болно; асуусан үг төлөвөөс арилна). Тийм / үгүй гэсэн үг өөрөө аль ч алхамд
  нэр болохгүй (`parseName`; өмнө нь «Мөн», «Угуй» нэрээр захиалга үүсэх боломжтой байв). Төгсгөлийн «э»-гийн цуваа нэг л янзаар
  хуваагдана: өмнө нь «Тиймээ» + 36 «э» + « шүү дээ» 5.7 с, 44 «э» 36 с үргэлжилдэг байв (экспоненциал — бие даасан аудит 2026-12-12;
  нэрийн / утасны алхмын бичвэр бүр энд ордог) — одоо < 1 мс, таних хэлбэр өөрчлөгдөөгүй (300 000 санамсаргүй хариугаар харьцуулсан).
  **Асуусан үгээ ДАВТАЖ хариулсан ганц бичвэр** («Тийм, Нялхмаа», «Нялхмаа мөн», «Нялхмаа биш» — `parseAskEcho`; engine үүнийг
  эрсдэлийн шалгалтаас ӨМНӨ уншина): давтсан үгийг хасаад үлдсэн нь тийм / үгүй, өөр эрсдэлийн дохиогүй бол хариу гэж авна —
  бичвэр хадгалалтад «[нэр]», AI руу явахгүй (4-р шалгалт: давтсан үгийн язгуураар ажилтанд шилжиж, нэр ил хадгалагддаг байв).
  «Үгүй» нь ЭНД нарийн — үлдэгдэл БҮХЭЛДЭЭ үгүйсгэл байх ёстой (≤ 4 үг: «Нялхмаа биш ээ», «Үгүй ээ, Нялхмаа биш шүү»; `pureNo`):
  ард нь өөр агуулгатай бичвэрийг («Нялхмаа биш нүд харахгүй болчихлоо») таахгүй — тааж авбал бүхэлдээ «[нэр]» болж нуугдаж,
  AI ч, ажилтан ч уншихгүй байв (5-р шалгалт, 2026-12-12); одоо ердийн эрсдэлийн зам: нууцлахгүй, AI уншина.
  Асуусан үг дангаараа, өөр үгтэй («Нялхмаа Дорж»), эргэж асуусан («Нялхмаа мөн?»), эрсдэлийн дохиотой («Биш, Нялхмаа хавдсан» —
  нууцлахгүй, ажилтан уншина) бол ердийн зам.
  **Нэрийн алхамд ӨГҮҮЛБЭР → хариуцсан ажилтанд (2026-12-12, эзэмшигчийн шийдвэр; `flow.js isSentenceLike`, `engine.js handle`):**
  үйл үгийн хэлбэр («…чихлаа / …чихсан», «…хгүй», «…аад / …ээд / …оод», «…маар / …мээр», «…аарай / …ээрэй», «…аач», «…ж / …ч
  байна»), бие, арьсны үг (нүүр, нүд, арьс, батга, толбо, уруул, хацар, хамар, шарх, сорви, хоолой, толгой…), шинжийн үг (өвдөх,
  хавдах / хаван, улайх, загатнах, тууралт, хорсох, хагарах, гуужих, идээ, ухаан, амьсгал, цус — «Их өвдлөө», «Хаван суугаад»),
  «хэрэгтэй / хэрэггүй», латин галиг («bn», «bna», «havdaad», «hgui», «nuur», «batga», «uhaan») агуулсан бичвэр нэр БИШ: нэр
  болгож авахгүй, дахин ч асуухгүй — шилжүүлгийн текст (AI-гүй, UB Beauty-гүй) сэдвээр нь: хүнд шинж — латинаар ч («uruul
  havdaad bn», «amisgal davchdaj bn», «uhaan aldlaa») — 103-тай яаралтай текст, бусад нь «хариуцсан ажилтанд шилжүүллээ»
  (`flow.js renderHandoff` → `handoff-topic.js`, AI замын кодын дохиогүй үеийн дүрэм); урсгал дуусна, ажилтан эх бичвэрийг Page
  Inbox-оос уншина. Хадгалалтад «[нэр]» хэвээр (нууцлалын дүрэм өөрчлөгдөөгүй — `parseName`, маск хуучнаар). «Нэр мөн үү»
  асуултад, нэр + өгүүлбэр НЭГ багцад (өмнө нь AI замд «[нэр]» болж нууцлагдсан хэлбэрээр очдог байв), хугацаа нь дууссан нэрийн
  алхамд ч ижил. Өмнө нь «Нүүр хорсоод байна», «nuur havdaad bn» мэт өгүүлбэрийг нэр гэж авч (хураангуйд «Нэр: …»), эсвэл
  «[нэр]» болгож нууж нэрээ дахин асуудаг байв — бичвэрийг AI ч, ажилтан ч уншдаггүй байв. Кодын эрсдэлийн дохиотой бичвэр
  хуучнаар AI замаар (сэдвийн — 103-тай — текст). Дан «-лаа / -лээ», «-сан / -сэн» төгсгөл ОРОХГҮЙ (нэрэнд түгээмэл:
  «Жаргалаа», «Гэрлээ», «Хасан», «Лувсан»); харин «…сан / …сэн байна» (язгуур ≥ 3 үсэг: «Гэмтсэн байна», «Хуурайшсан байна» —
  «Хасан байна» биш), гэмтэх, хуурайших, ширүүсэх, түлэгдэх, шатах, «хүнд» — өгүүлбэр (дахин аудит 2026-12-12); «… гэж / гээд
  бичээрэй / бичээд өгөөрэй / оруулаарай / тэмдэглээрэй / бичнэ үү» төгсгөлийг тооцохгүй; латин үйл үгийн төгсгөлийг ЖИЖИГ
  үсгээр эхэлсэн үгэнд л («Mahmood», «Saeed» — нэр); «ухаан», «цус», «идээ» зөвхөн бүтэн үг («Ухаант», «Цусмаа» — нэр); том
  үсэгтэй латин нэр + «bn / baina» («Bold bn», «Bat-Erdene baina», «Б.Болд bn») — кирилл «Бат Болд байна» шиг нэр, туслах үггүйгээр
  хадгална («Bold»; `flow.js latinIntroName` — өмнө нь «Bold bn» гэж хадгалж, «Bold baina»-д нэрийг дахин асуусаар байв); «Aris»,
  «Arsaa», «Банзрагч байна» (-гч), «Серж байна», «… Петрович байна», «Лувсан / Баасан байна» — нэр; товчны үг («болих»,
  «цуцлах», дугаар) хэзээ ч өгүүлбэр биш. Гурав дахь аудит (2026-12-12): том үсэгтэй латин шинжийн үйл үг + «bn» («Havdsan bn»,
  «Havdaj baina», «Ovdoj bn», «Tuurlaa bn» — `LATIN_INTRO_VERB_RE`) нэр болж (эсвэл нэрийг дахин асуусаар) байв — одоо өгүүлбэр;
  «Бие муу / Дотор муу / Хэцүү / Халуун / Хөндүүр / Сул дорой байна», «Тарьсан газар хатуурсан», «Товойсон», «Яр гарсан», «Хөх /
  Хар болсон» — өгүүлбэр (өмнө нь нэр). Эцсийн аудит (2026-12-12): «Havantai baina», «Yaaraltai baina», «Tuuralttai baina» нэр
  («Havantai») болж байв; «Harshlaa», «Havdsan», «Muudsan», «Tsairlaa» (том үсгээр, ганцаараа) мөн нэр болдог байв — одоо латин
  шинжийн ЯЗГУУР (`LATIN_SYMPTOM_RE`: havd, havan, harsh, muud, tsair, hohor, haluur, tuur, ulai, zagatn, ovd, yaaral, huurai…;
  англи swell, allerg, rash, pain, emergency, help…) том үсгээр ч өгүүлбэр, «Ulaan Bolson», «Hoh Bolloo», «Tuslaach», «Emch» ч;
  кирилл «Хүндэрсэн», «Цайрлаа», «Муудсан». Дахин шалгалт (2026-12-12): «-tai / -tei / -toi» тэмдэг нэр («Ovchtei», «Batgatai»,
  «Tolbotoi»; язгуур ≥ 3 үсэг — «Altai» нэр), «-gui» («Uhaangui»; язгуур ≥ 4 — «Nergui» нэр), «ovch / uvch», «dordson», «chinersen»,
  «shiruussen», англи sore / acne / nausea / vomit / red / hot / dry / headache…; англи богино үг БҮТЭН үгээр («hurt» —
  «Hurtsbaatar» нэр хэвээр; «Red baina» — main дээр нэрийг дахин асуудаг байсан, «Bold bn» дүрмээс хойш нэр болж байв). Нэрэнд
  түгээмэл эхлэлтэй давхцахгүй язгуур л («Tuul», «Khaliun», «Ulaanaa», «Khorloo», «Altai», «Ideebayar», «Tsusmaa» — нэр хэвээр;
  «Ulaan bn» — «Улаан» нэр ч байж болох тул нэр). Мөн өмнө нь ажилтанд шилждэг байсан нэр одоо нэр болно: хоёр эхний үсэг
  «B. B. Bold bn», туслах үгийн том үсэг «Bold BN», «Khasan bn», «Hassan bn», «-nasan» нэр («Enkhnasan bn», «Энхнасан байна» —
  гийгүүлэгч + «на» + «сан»; «Унасан байна» — өгүүлбэр хэвээр). БҮХЭЛДЭЭ том үсгээр бичсэн нэр + туслах үг («BOLD BN») ажилтанд
  хэвээр: жагсаалт бүрэн биш тул том үсэгтэй, жагсаалтад ороогүй шинж («OVCHTEI BN» мэт) нэр болохоос сэргийлнэ (дахин шалгалт).
  Нийлэг нэрсийн 1150 хэлбэр дээр хуурамч эерэг 0; эцсийн аудитын 4567 хэлбэр (нэр + «байна / bn / baina», овгийн үсэг, жижиг,
  ТОМ үсэг) дээр ажилтанд шилжих нь ЗӨВХӨН жижиг үсгээр (144) эсвэл бүхэлдээ том үсгээр (72) бичсэн латин нэр + туслах үг
  («bold bn», «BOLD BN» — доорх мэдэж үлдээсэн). Мэдэж үлдээсэн: дээрх шинжгүй дан үг / нэрийн
  хэлбэртэй бичвэр («Болд гэж бичээрэй» — бүтнээрээ; «Түр хүлээ», «Дараа бичье», «Цуцалъя», «Ирэх долоо хоногт» — эмнэлгийн
  бус) нэр гэж авагдсаар (хураангуйд харагдана — «Нэр засах»); аюулгүй тал руу: нэр + үйлчилгээний нэр («Бат Болд, нүүр
  цэвэрлэгээ»), жижиг үсгээр бичсэн «saeed», «masood», «bold bn», «bat baina» (жижиг үсгийн нэр + туслах үгийг өгүүлбэрээс ялгах
  шинж алга), бүхэлдээ том үсгээр «BOLD BN», «Mahmood bn», «Jackson bn», «Raj bn», «Буцаарай», «Цуцлаарай» (бичгээр — товч биш), хугацаа нь
  дууссан нэрийн алхамд «Нүүр цэвэрлэгээ» мөн ажилтанд шилжинэ. Кодын эрсдэлийн
  дохиотой бичвэр нэрийн алхамд нууцлагдахгүй (хуучин дүрэм; ажилтан, AI уншина) — шинэ яаралтай үг энэ хүрээг бага зэрэг
  өргөсгөнө («Бат Болд, амьсгал давчдаад байна» — нэр нь AI-д очно); хуурамч эерэгийг аудитаар багасгасан.
  **Утасны алхам FAIL-CLOSED (2026-12-20, нийлэг шалгалт — ЭЗЭМШИГЧ, ЭМЧ, АЖИЛТАН ХЯНААГҮЙ; `flow.js phoneStepLeftover`,
  `engine.js` утасны алхам):** ЗӨВ дугаартай бичвэрийн үлдэгдэл бүхэлдээ ЗӨВШӨӨРӨГДСӨН үг (дугаар өгөх сул үг — кирилл / латин,
  «bn / baina», «нэр / гэдэг», холбогдох / захиалах хэллэг, талархал, ганц үсэг, захиалгад ӨГСӨН нэрийн үг) биш бол захиалга
  ҮҮСГЭХГҮЙ — хариуцсан ажилтанд (сэдвийн текст; кодын хүнд шинжгүй бол ерөнхий). Доорх жагсаалтын «99112233 Bold / Batdorj /
  Banzragch bn», «… Энхнасан байна», «Нэр Дорж Сүрэн 99112233», «99112233 гэхдээ маргааш очиж болох уу» (өгсөн нэрээс өөр нэр,
  танигдаагүй агуулга) одоо захиалгагүй ажилтанд; «99112233 халуунтай (байна)», «… haluuntai», «… хaлуун» (холимог бичиг),
  «… халуунтаи» (алдаа), «Миний нэр Хялбар, утас …», «Бат Болд … маргааш», «Bat Bold …» (галиг) мөн. Таамагласан нэр захиалгыг
  зөвшөөрөхгүй. Шинжийн жагсаалт БИШ — шинжийн хамрах хүрээг баталгаажуулахгүй. Маск өөрчлөгдөөгүй (нэрийн хэлбэртэй үлдэгдэл
  мөрөнд бүтэн «[утас]» — ажилтан эх бичвэрийг Page Inbox-оос уншина).
  **Утасны алхамд ӨГҮҮЛБЭР → хариуцсан ажилтанд, захиалгагүй (2026-12-12, эзэмшигчийн шийдвэр — PR 80-ийн шалгалтын MAJOR 2;
  `flow.js isPhoneStepSentence`, `engine.js` утасны алхам):** нэрийн алхмын дүрмээр өгүүлбэр бол («99112233 нүүр хорсоод
  байна», «Нүүр Хорсоод 99112233», «НҮҮР ХОРСООД БАЙНА», «Батгатай», «99112233 havdaj bn», «99112233 nuur havdaad bn») ЗӨВ
  дугаартай ч захиалга ҮҮСГЭХГҮЙ — шилжүүлгийн текст сэдвээр нь (хүнд шинж — латинаар ч — 103-тай; бусад нь «хариуцсан ажилтанд
  шилжүүллээ»), урсгал дуусна, AI-гүй, UB Beauty-гүй; ажилтан эх бичвэрийг Page Inbox-оос уншина. Өмнө нь зөв дугаартай бол
  захиалга шууд үүсч үлдсэн бичвэрийг хэн ч уншдаггүй, дугааргүй бол нэр гэж тааж хаядаг байв. Дугаар өгөх ердийн хэлбэр хуучнаар
  захиална: «99112233 bn / baina / байна», «Бат Болд 99112233», «Утас 99112233 шүү», «Миний дугаар 99112233», «99112233 дээр
  холбогдоорой», «99112233 руу залгаад өгөөрэй», «… дугаараар захиалаарай / оруулаарай / бүртгээрэй», «… руу мессеж бичээрэй»,
  «… цаг авмаар байна», латинаар «… zahialmaar bn», «… tsag avmaar bn», «… zalgaad ugnu uu», «Minii utas 99112233 bn», «99112233
  Bold bn», «99112233 Batdorj / Banzragch bn» (холбогдох / захиалах хэллэгийг хасаад шалгана — бусад үг хуучнаар шалгагдана:
  «99112233 залгаарай, нүүр хавдаад байна» — өгүүлбэр; латин туслах үг «bn / baina» зөвхөн бусад латин үг нь дугаар өгөх сул үг
  — «utas», «dugaar», «minii», «ene», «shuu», «za» — эсвэл том үсгээр эхэлсэн нэр бол тооцохгүй). Латин үйл үг, шинжийн хэлбэр
  утасны алхамд ТОМ үсгээр ч өгүүлбэр: «99112233 havdsan bn», «… Havdaad bn», «… HAVDAAD BN», «… Uvduud bn», «… jiremsen bn»,
  «… Tuurlaa bn», «… bold bn» (PR B-ийн бие даасан шалгалт 2026-12-12 — өмнө нь эдгээр захиалга үүсгэж, эсвэл ердийн хэллэг
  ажилтанд шилжиж байв; `flow.js isPhoneStepSentence`). **Эцсийн аудит (2026-12-12, MAJOR):** латин шинжийн ЖАГСААЛТААР шалгадаг
  байсан тул жагсаалтад ороогүй шинж («99112233 havdana», «… harshlaa», «… tuuralttai», «… yaaraltai», «… Havantai bn», «… my
  face is swollen», «Swelling 99112233», кирилл «… Хүндэрсэн», «… Цайрлаа») захиалга үүсгэж байв (нийлэг 1710 хэлбэрийн 368) —
  одоо ЗӨВ дугаартай (захиалга үүсэх гэж буй) бол латин үгийг ЗӨВШӨӨРӨГДСӨН жагсаалтаар: үг бүр туслах үг («bn / baina»), дугаар
  өгөх сул үг (`PHONE_FILLER_LATIN`: «utas», «dugaar», «minii», «eej mini», «nuhur», «bayarlalaa», «oroi», «ajliin tsagaar»,
  «viber», «my number is», «call me», «bayartai»…), ганц үсэг, том үсгээр эхэлсэн НЭР (шинжийн язгуургүй — «Bold», «Khasan»,
  «Enkhnasan», «Hurtsbaatar»; «Ovchtei», «Tolbotoi» биш — «-tai / -tei / -toi», «-gui» тэмдэг нэр), эсвэл өгсөн нэрийн үг
  («99112233 bold», «99112233 BOLD», нэр нь «Bold» бол) байх ёстой — бусад нь өгүүлбэр (1710 хэлбэрийн 0 захиалга үүсгэнэ).
  Бүхэлдээ том үсэгтэй бусад үг («99112233 OVCHTEI BN», «… UHAANGUI BN») — өгүүлбэр (дахин шалгалт 2026-12-12: жагсаалтад ороогүй
  том үсэгтэй шинж захиалга үүсгэж байв). Зөв дугааргүй бол (захиалга үүсэхгүй) хуучнаар зөвхөн латин өгүүлбэрийн / шинжийн үгээр
  («991122334 gehdee Bold» — дугаарыг дахин асууна). Мөн «99112233 eej mini», «… Энхнасан байна», «… Khasan bn», «… энэ дугаар
  руу мэдээлэл явуулаарай», «… medeelel yavuulaarai», «… ruu yariarai» — захиална (өмнө нь ажилтанд). Мэдэж үлдээсэн (ажилтанд,
  захиалгагүй — аюулгүй тал): бусад латин үг («99112233 margaash irne», «… tsagtaa irne»), жижиг эсвэл бүхэлдээ том үсгээр
  бичсэн, өгсөн нэрээс өөр латин нэр («99112233 bat erdene», «… bold bn», «… BAT»), нэрийн хэлбэртэй латин үйл үг
  («99112233 Mahmood»), «99112233 дуудаарай» («түргэн тусламж дуудаарай»-г далдлахгүйн тулд «дуудах»-ыг хасахгүй), «99112233 болж
  байна уу» / «bolj bn» («хар болж байна» мэт шинжийг алгасахгүйн тулд). Нийлэг ердийн 122 хэлбэрийн 104 нь захиална. Латин нэр + дугаар
  («Batdorj bn 99112233») — дугаарыг хуучнаар дахин асууна. Дугааргүй, нэрийн хэлбэргүй кирилл бичвэр («нүүр хорсоод байна»)
  хуучнаар AI замаар (AI уншиж ажилтанд шилжүүлнэ); «… руу залгаарай» = «ажилтантай ярих» хүсэлт (хуучнаар); кодын эрсдэлийн
  дохиотой бичвэр хуучнаар AI замаар (103-тай текст, захиалгагүй).
  **Төлбөрийн алхамд ЛАТИН бичвэр → хариуцсан ажилтанд (2026-12-12, эзэмшигчийн шийдвэр — MAJOR 1; `engine.js` төлбөрийн
  алхам):** ботын ярианд төлбөр хүлээж буй алхамд латин үсэгтэй, танигдаагүй бичвэр (төлбөрийн яриа биш — `isPayTalkOnly`;
  тушаал биш — `parseTyped`: «ok», «za», «yes», «tiim», «bolih», «cancel»…; «ok / za»-гийн бичлэгийн хувилбар, давталт биш —
  `isAckOnly`: «okay», «okey», «oki», «k», «zaa», «za za», «ok ok», «Tiim shuu» — PR B-ийн бие даасан шалгалт 2026-12-12;
  «okeyy», «za za za za», «ok ok ok ok», «Ok tegii», «zaa daa» — ≤ 5 үг, давтагдсан сүүлийн үсэг (шугаман — урт бичвэрт удаашрахгүй),
  «daa / dee / shuu» — эцсийн аудит) →
  шилжүүлгийн текст сэдвээр нь (хүнд шинж — «uruul havdaad bn», «amisgal davchdaj bn» — 103-тай; «tulchihluu», «bayrlalaa»,
  «thanks», «ok?» — ерөнхий) + «Захиалга тань хэвээр
  байгаа. Төлбөрөө төлсөн бол дээрх «Төлбөр шалгах» товчийг дарж шалгана уу.» (цаг хадгалах хугацаа дууссан бол «хэвээр» гэж
  амлахгүй — «Захиалгынхаа төлөвийг дээрх «Төлбөр шалгах» товчийг дарж шалгана уу.»). Яриа ажилтанд; төлбөр хүлээж буй төлөв,
  «Төлбөр шалгах» товч хэвээр (доорх «Төлбөрийн төлөв — яриа ажилтанд шилжсэн ч»); ажилтан хариултал «Төлчихлөө»-д бот дуугүй.
  Өмнө нь бот төлөвийг л дахин хэлж, латин бичвэрийг (латинаар бичсэн хавдар ч) хэн ч уншдаггүй байв. Хуучнаар: үсэггүй бичвэр
  («👍», «50000»), «ok / za» (бичлэгийн хувилбар ч), латин үсэгтэй цэвэр төлбөрийн яриа («QPay-ээр төлсөн») → төлөв; кирилл чөлөөт бичвэр → AI; товч
  (код нь танигдаагүй хуучин товч ч) хамаарахгүй. Мэдэж үлдээсэн: латинаар бичсэн талархал, мэндчилгээ ч ажилтанд очно (аюулгүй
  тал руу).
- **Зураг / файл урсгалын дунд (2026-12-07; `engine.js media`, `pipeline.js` `media_template` салаа):** идэвхтэй урсгалд ЗӨВХӨН
  хавсралт (зураг, бичлэг, дуут мессеж, файл; стикер биш) ирвэл захиалга тасрахгүй — «Таны илгээсэн файлыг хүлээн авлаа. Зураг,
  бичлэгийг тань хараахан хэн ч үзээгүй байна… ажилтанд үзүүлэх бол «Ажилтантай ярих»… бие хүндэрвэл хариу хүлээлгүй залгана уу»
  + ТЭР алхам дахин (+ «Ажилтантай ярих» товч). Зургийг харахгүй, агуулгад нь хариулахгүй, AI дуудахгүй, захиалга үүсгэхгүй —
  тогтмол текст. Яриа ботынх хэвээр; ноорог `flow: { step, media: true }` → admin «Ноорог»-т **«Зураг / файл ирсэн»** тэмдэгтэй,
  «Ажилтанд шилжсэн» шүүлтэд орно (зургийг ажилтан Page Inbox-оос үзнэ). Нэг дор дараалан илгээсэн зургууд (эхнийхээс ≤ 60 с,
  `MEDIA_BURST_MS`) = нэг удаа (дахин хариулахгүй). Эхний зургийн хариу урсгалыг ДУУСГАСАН бол («төлөгдөж баталгаажлаа», «цаг
  чөлөөлөгдлөө», цагийн систем унасан) төлөв арилдаг тул дарааллыг `messenger_threads/{h}.bkMediaAt` (зөвхөн мөч; хуучирмагц
  арилна) үргэлжлүүлнэ — баримтын зургаа хоёр удаа дараалан илгээсэн хүний хоёр дахь зураг яриаг ажилтанд шилжүүлэхгүй.
  **Хоёр дахь удаад** хуучин зам: зургийн загвар + «Цаг захиалга тань дуусаагүй үлдлээ — … Сайтаар өөрөө захиалах бол: <холбоос>»
  → яриа ажилтанд, урсгал цуцлагдана. **Төлбөрийн алхамд** (тоолуур тусдаа — гүйлгээний баримт үргэлж хариу авна): төлбөрийг
  QPay-ээс шалгаж төлөвийг хэлнэ + сануулга; хоёр дахь удаад ажилтанд, гэхдээ төлөв, «Төлбөр шалгах» товч хэвээр («Захиалга тань
  хэвээр байгаа…»; цаг хадгалах хугацаа ДУУССАН бол «хэвээр» гэж амлахгүй — «Захиалгынхаа төлөвийг … товчийг дарж шалгана уу»,
  `mediaDraft` тэмдэглэл `pay_late`). Аюулгүй тал: сануулгыг илгээж чадахгүй бол (`preflight`: зогсоолт, цонх, хуучирсан мессеж,
  ажилтан яг одоо хариулж байна) UB Beauty-г дуудахгүй, хуучнаар ажилтанд; хугацааны төсөв хүрэлцэхгүй бол ХОЙШЛУУЛАХГҮЙ — хуучин
  загвар хариу тэр дороо (хойшлуулсан зургийг хүлээн авагчгүй нөхөлт боловсруулбал үйлчлүүлэгчид юу ч очихгүй); илгээлт бүтээгүй
  бол мөн ажилтанд; цагийн систем унасан, эсвэл үйлчилгээ захиалга авахгүй болж алхам ангилал руу буцсан үед ч сануулга
  мэдэгдлийн ӨМНӨ очиж, тэмдэг бичигдэнэ. Текст + зураг нэг багцад ирвэл хуучнаар текстээр (AI зам).
- **Төлөв үйлчлүүлэгчийн харсантай таарна:** дараагийн алхмын төлөв зөвхөн мессеж амжилттай илгээгдсэн үед бичигдэнэ
  (`threadFieldsOnSent`); мессеж бүр шинэ token-той, хуучин товч = одоогийн алхмыг дахин харуулна. Товчны payload = богино
  үсэг-индекс (`BK:<token>:<n>`) — UUID, огноо орохгүй (`safeCode` тоон дараалалтай кодыг хаядаг).
- **Гаж нөлөөний өмнө:** `outbound.preflight()` (зогсоолт, ажилтан оролцсон, хуучирсан мессеж…) давсан үед л `POST /bookings`;
  таг — ярианд өдөрт ≤ 3 мессеж (утас илгээсэн), нийт сүүлийн хоёр цагт ≤ 16 POST (UB Beauty түлхүүр тутамд цагт 20, оролдлого
  бүрийг тоолдог; үхсэн захиалгын дараах хоёр дахь POST ч тоологдоно). Idempotency-Key = урсгал (`flowId`) + сонгосон цаг + утаснаас
  тогтмол → ТЭР урсгал дотор хариу алдагдаад дахин илгээхэд нэг л захиалга (шинэ урсгалд UB Beauty-ийн давхардлын шалгалт хамгаална).
- **Төлбөр:** PSID хадгалдаггүй тул бот төлбөр орсныг өөрөө мэдэгдэж чадахгүй — үйлчлүүлэгч «Төлбөр шалгах» дарахад хариулна
  (UB Beauty-д SMS тохируулсан бол SMS очно). QPay холбоос зөвхөн товчинд (текст, Firestore-д орохгүй). Hold 15 минут.
  Төлөгдөөгүй төлөвийн хариу (2026-12-12, эзэмшигчийн шийдвэр — F2): «Төлбөр хараахан бүртгэгдээгүй байна: … 10:15 хүртэл
  төлөөд «Төлбөр шалгах»-ыг дахин дарна уу. Төлсөн бол дахин төлөх шаардлагагүй — гүйлгээ бүртгэгдэхэд хэдэн минут болж
  магадгүй, хэсэг хүлээгээд дахин шалгана уу.» (`flow.js PAY_TWICE_NOTE`) — төлчихөөд «бүртгэгдээгүй» гэж харсан хүн дахин
  төлөхгүйн тулд; «QPay-ээр төлөх» товч хэвээр (төлөөгүй хүнд хэрэгтэй). Танилцуулгын мөр, зургийн сануулгатай ч товчтой
  мессежийн 640 тэмдэгтэд бүтнээрээ багтана (тест).
  Шалгалт унахад (UB Beauty / QPay хариулаагүй, түлхүүр, суваг түр хаалттай) «сайтаар захиална уу» БИШ: «Төлбөрийг одоогоор шалгаж
  чадсангүй. Хэдэн минутын дараа «Төлбөр шалгах»-ыг дахин дарна уу. Төлсөн бол дахин төлөх шаардлагагүй…» + «Төлбөр шалгах» товч
  (`messageForError(…, { where: 'check' })`, `checkButtons`; «дөнгөж шалгалаа» — минутад ≤ 6 — өөрийн текстээр); захиалга, төлөв
  хэвээр, тохиргооны алдаа «Серверийн төлөв»-т.
- **Төлбөрийн төлөв — яриа ажилтанд шилжсэн ч (2026-12-07; `engine.js payStatus`, илгээх төрөл `pay`):** төлбөр хүлээж буй
  (`pay`) төлөв ажилтанд шилжихэд АРИЛАХГҮЙ (`flow.js cancelFields` — UB Beauty-д захиалга, hold аль хэдийн үүссэн). Ажилтных
  ярианд бот ЗӨВХӨН төлбөрийн төлөвийг хэлнэ: (а) «Төлбөр шалгах» товч (`BK:pay:<ref>`) — ажилтан хариулсан байсан ч үргэлж;
  (б) ажилтан хараахан хариулаагүй үед ГАНЦ, зөвхөн төлбөрийн тухай богино бичвэр («Төлчихлөө», «Төлбөрөө шалгаад өгөөч»,
  «Мөнгө орсон уу» — `isPayTalkOnly`: ЗӨВШӨӨРӨГДСӨН ҮГСИЙН жагсаалт — үг бүр төлбөр хийсэн / шалгуулах үг; ≤ 6 үг, ≤ 60 тэмдэгт,
  тоогүй, эрсдэлийн дохиогүй). **Дор хаяж нэг үг төлбөрийг НЭРЛЭСЭН байх ёстой** — төлөх / шилжүүлэх үйл үгийн дууссан хэлбэр,
  эсвэл «төлбөр / мөнгө / урьдчилгаа / шилжүүлэг / гүйлгээ / QPay»: «Шалгаад өгөөч», «Шалгаарай», «Орсон уу», «Баталгаажсан уу»
  дангаараа ҮГҮЙ (юуг шалгуулах гэсэн нь тодорхойгүй — өмнөх асуулт, зураг, шинжилгээ ч байж болно; 4-р шалгалт). «…өгөөч / үзээч»
  зөвхөн «шалгаад / шалгаж»-ийн ард, тэр хоёрын ард заавал тийм үг; асуух «уу / үү» зөвхөн төлбөр ОРСОН / ТӨЛӨГДСӨН /
  БАТАЛГААЖСАН эсэх эсвэл шалгахыг хүссэн хэлбэрийн ард («Мөнгө орсон уу», «Төлбөр баталгаажсан уу», «Төлбөрөө шалгана уу»);
  асуултын тэмдэг зөвхөн тэр «уу / үү»-гийн ард («Төлчихлөө?», «Мөнгөө шилжүүлсэн?» үгүй); дуусаагүй үйл үг («Төлчих»,
  «…шилжүүлчих» = тушаал), «Би шалгана» үгүй. Төлбөрийн нэр үг («төлбөр / мөнгө / урьдчилгаа / шилжүүлэг / гүйлгээ») байвал
  СҮҮЛИЙНХИЙН нь АРД өгүүлэхүүн (төлсөн / шилжүүлсэн / орсон / шалгаад / баталгаажсан… — `PAY_PREDICATE_RE`) заавал: «Төлсөн
  мөнгөө», «Төлсөн мөнгөө одоо», «Шилжүүлсэн мөнгөө сая», «Төлбөрөө сая» = дуусаагүй өгүүлбэр («…буцааж авъя» дагаж болзошгүй) →
  үгүй (5-р шалгалт: өмнө нь зөвхөн нэр үгээр ТӨГССӨН бичвэрийг л хасдаг байв); «Мөнгөө төлчихлөө шүү», «Төлсөн мөнгө орсон уу»,
  «Төлбөрөө сая төлсөн» → тийм. «Буруу төлчихлөө», «Хоёр удаа
  төлчихлөө», «Мөнгөө шилжүүлээд өгөөч», «Зургийг шалгаад өгөөч», «Төлбөр хэд вэ», «Мөнгөө шилжүүлсэн үү» (ажилтнаас асуусан),
  «Мөнгө юу хийсэн», «Би шалгая», «Төлсөн мөнгөө …», цуцлах, латин → үгүй (энд AI-ийн хориг байхгүй тул нарийн). Багцад ГАНЦ
  мессеж (хажууд нь зураг, стикер, өөр бичвэр, товч ирсэн бол үгүй), төлөв идэвхтэй (hold + 24 цаг) байх ёстой. Бусад бичвэр,
  зураг → бот дуугүй (ажилтных).
  **Бичвэрийн зам хаагдах нь** (`messenger_threads/{h}.payTextOff` = хамгийн сүүлийн хаах шалтгааны МӨЧ; `pipeline.js` тооцож,
  ярианы төлөвтэй нэг бичилтээр хадгална). Зарчим: ярианд хэн ч уншаагүй, эмнэлгийн агуулгатай БАЙЖ БОЛЗОШГҮЙ зүйл байвал бот
  бичвэрт ярихгүй (ботын хариу ажилтны ирсэн хайрцагт яриаг «хариулсан» мэт харагдуулна) — зам зөвхөн яриаг шилжүүлсэн шалтгаан
  гэмгүй нь ТОДОРХОЙ, түүнээс хойш ярианд төлбөрийн бичвэр / товч / стикерээс өөр юу ч ирээгүй үед нээлттэй. Хаана:
  - эрсдэлийн дохиотой мессеж («ажилтантай ярих» хүсэлтээс бусад) — ярианы ямар ч төлөвт;
  - зураг / бичлэг / дуут мессеж / файл (стикер биш) — ярианы ямар ч төлөвт: агуулгыг нь AI ч, код ч уншдаггүй (ботын ярианд
    төлбөрийн алхамд ирсэн эхний зурагт бот төлбөрийн төлөвөөр хариулдаг хэвээр — хаалт нь дараа нь ажилтанд шилжсэн ярианы
    БИЧВЭРИЙН замд л хамаатай);
  - ажилтных ярианд ирсэн, төлбөрийн тухай БИШ бичвэр (`isPayTalkOnly`-д таараагүй — латин ч, богино ч, төлбөрийн үггүй «Шалгаад
    өгөөч» ч): ажилтанд хандсан асуулт, кодын дохио танихгүй эмнэлгийн агуулга («Нүүр хорсоод байна») байж болно. Товч биш;
  - БОТЫН ярианд захиалгын урсгал УНШИЛГҮЙ залгисан бичвэр (`engine.js` `step` → үр дүнгийн `unread` → `pipeline.js deliver({
    unreadAt })`; 5-р шалгалт, 2026-12-12 — тийм бичвэрийн дараах «Ажилтантай ярих» замыг нээдэг байв): латин / танигдаагүй
    бичвэрт алхмыг дахин харуулсан («Доорх товчноос сонгоно уу»; төлбөрийн алхамд 2026-12-12-ноос ажилтанд шилжүүлнэ — дээрх); нэрийн алхамд нэр гэж
    АВААГҮЙ бичвэрт нэрийг дахин асуусан («нэр мөн үү» асуултын тийм ч биш, үгүй ч биш хариу мөн); утасны алхамд дугаар + ӨӨР
    агуулга — буруу дугаар + латин бичвэр ч, **ЗӨВ дугаар + өөр агуулга ч** (өгүүлбэр биш бол — «Нэр Дорж Сүрэн 99112233»: 2026-12-20-оос
    захиалгагүй ажилтанд — дээрх FAIL-CLOSED; өгүүлбэр бол — «99112233 нүүр хорсоод байна» — 2026-12-12-ноос
    захиалгагүй ажилтанд; «Ок 99112233»-ийн «ок» урсгалын туслах үгийн жагсаалтад байхгүй — туслах үг биш, өөр агуулга); утасны
    алхамд хэлбэрээр нь л «нэр» гэж ТААГААД хаясан бичвэр — өгсөн нэртэй
    ЯГ ТААРААГҮЙ (өөр нэр, өгсөн нэртэй ОЙРОЛЦОО үг — «Бат Болд» гэсэн хүний «Болдоо»; дан ч, дугаарын хажууд ч; өгүүлбэр
    — «Нүүр Хорсоод», «НҮҮР ХОРСООД БАЙНА», «… гэдэг», «Батгатай», «батга болдоггүй» — 2026-12-12-ноос ажилтанд — `flow.js isNameGuess` / `exactKnown`;
    тэр бичвэр нэр болохгүй, «[нэр]» / «[утас]» болж нуугддаг; маскийн дүрэм `matchesKnown` ойролцоо үгийг нэр гэж нуудаг хэвээр);
    хугацаа нь дууссан нэрийн алхамд ирсэн нэр шиг бичвэр («хугацаа дууссан, эхнээс нь» гэж хариулаад «[нэр]» болгож хаядаг;
    өгүүлбэр бол дээрх дүрмээр ажилтанд) — 6, 7-р шалгалт, 2026-12-12. Нэрийн алхмын өгүүлбэрийн шилжүүлэлт (урсгалын өөрийн
    шилжүүлэлт) мөн хаана — утасны алхмын өгүүлбэр, төлбөрийн алхмын латин бичвэрийн шилжүүлэлт ч мөн; шалтгааны мөч = мессеж + 8 с
    (боловсруулсан «одоо» биш). Тэр бичвэрийг AI ч, ажилтан ч уншаагүй. Хаахгүй: үсэггүй бичвэр («???», дан тоо), ТАНИГДСАН оролт
    (товч — код нь танигдаагүй хуучин товч ч, бичиж сонгосон тоо / өдөр / цаг, дугаар — туслах үгтэй «Утас: 99112233», өгсөн
    нэртэйгээ «Бат Болд 99112233», «За 99112233», бот дугаарыг дахин асуудаг «ЗА 99112233» (ерөнхий шүүлтүүр РД гэж үздэг
    хэлбэр) ч, нэр гэж авсан бичвэр, утасны алхамд ӨГСӨН нэрээ яг давтсан бичвэр (өөр хэлбэрээр бичсэн нэр — «Болдоо», «Батболд»,
    латинаар — яг таарахгүй тул хаана: аюулгүй тал руу), тийм / үгүй, «цаг авъя» / «Нэр засах» мэт тушаал,
    төлбөрийн алхамд ЦЭВЭР төлбөрийн яриа — латин үсэгтэй ч: «QPay-ээр төлсөн»; төлөв нь яг түүний хариу), AI замд шилжсэн кирилл
    асуулт (AI уншина). Хариу хүрээгүй ч шалтгаан хэвээр — илгээлт унасан ч, илгээх боломжгүйгээс (өдрийн таг г.м.) мессеж
    хариугүй хаягдсан ч (`engine.js book` → `drop`); хүрсэн бол илгээлтийн бүртгэлтэй нэг бичилтээр;
  - шилжсэнээс хойш пэйжээс ЯМАР Ч мессеж гарсан — ажилтан, эсвэл хэрэглэгчийн мессежээс ≤ 8 с-ийн дараах хурдан хариу (хатуу
    бодлого «автомат» гэж ангилдаг; «төлчихлөө»-тэй нэг багцад ирсэн ч). Манай ботын өөрийн echo биш;
  - яаралтай зогсоолтын үед үйлчлүүлэгчийн мессеж ирсэн (тэр үед агуулгыг хадгалдаггүй тул эрсдэлтэй эсэхийг мэдэхгүй);
  - яриа ботын «гэмгүй» шилжүүлэлтГҮЙГЭЭР ажилтных болсон: ажилтан өөрөө бичсэн, яриаг Page Inbox авсан
    (`take_thread_control`), Meta `thread_owned` буцаасан (`outbound.js`), эсвэл шилжүүлсэн шалтгаан зөвшөөрөгдсөн жагсаалтад
    БАЙХГҮЙ (`agent.js benignHandoff` → `payTextOk`). Нээлттэй үлдэх шилжилт: үйлчлүүлэгч өөрөө ажилтан хүссэн; AI асуултыг
    итгэлтэй уншаад эрсдэлгүй гэсэн боловч хариулж чадаагүй (мэдлэгт байхгүй, зохиосон үнэ / хувь / урамшуулал). Хаалттай: кодын
    эрсдэлийн дохио; AI-ИЙН ӨӨРИЙН ангилал ажилтан шаардсан сэдэв эсвэл танигдаагүй (`benignIntent` — кодын «ажилтан хүссэн» дохио
    AI-ийн «эмнэлгийн асуулт / гаж нөлөө / гомдол» гэсэн ангиллыг ноорогт дардаг тул AI-ийн саналыг шууд шалгана; 4-р шалгалт);
    `human_reason = risk`; эргэлзсэн (`low_confidence`); ангилж чадаагүй («бусад»); латин бичвэр; зураг / файлын загвар хариу; AI
    хариу өгөөгүй (алдаа, татгалзсан, сарын / өдрийн хязгаар); урсгалын өөрийн шилжүүлэлт — шинэ шалтгаан нэмэгдвэл анхдагчаар
    хаалттай. Мэдэгдэл хүрсэн бол хаалт илгээлтийн бүртгэлтэй НЭГ бичилтээр (`threadFieldsOnSent`) бичигдэнэ. Илгээлт өөрөө
    тавьсан хаалтыг (`thread_owned`) ТЭР дуудлагын «гэмгүй шилжүүлэлт» арилгахгүй (5-р шалгалт: шийдэгдсэн хаалттай ярианд
    «Ажилтантай ярих»-ын мэдэгдэл `thread_owned`-оор унахад зам нээгддэг байв).
  **Шалтгааны мөч:** үйлчлүүлэгчийн мессежээс үүдсэн шалтгаан (эрсдэлийн дохио, зураг, ажилтных ярианы бичвэр, зогсоолтын үеийн
  мессеж, урсгал залгисан бичвэр) = мессежийн мөч **+ 8 с** (`STRICT_AUTOMATION_ECHO_MS`): мессежээс ≤ 8 с-ийн дараах пэйжийн
  мессеж хүний хариу байж чадахгүй (ангилагч ч «автомат» гэдэг) — дараалал алдагдаж, тийм автомат хариу мессежээсээ ӨМНӨ
  боловсруулагдан «ажилтан» гэж ангилагдсан ч шалтгааныг «шийдсэн» болгохгүй (5-р шалгалт). Пэйжийн мессежээс үүдсэн шалтгаан
  өөрийн мөчөөр. Хаалтын мөч хэзээ ч ухрахгүй (шинэ шалтгаан, шилжүүлэлт, `thread_owned` — хамгийн хожуу нь).
  Хаалт НААЛДАМХАЙ: яриа ботод буцсан ч, бот хариулсан ч (AI-ийн хариу, захиалгын алхам, зургийн сануулга, төлбөрийн төлөв)
  хэвээр — ботын хариу бүр түүхийг уншдаггүй тул «бот хариулсан = уншигдсан» гэж үзэхгүй (4-р шалгалт: ботын ярианы товчны
  хариу, зургийн сануулга хаалтыг арилгаж, дараагийн «Ажилтантай ярих»-аар зам нээгддэг байв). **Арилах цорын ганц зам:**
  хамгийн сүүлийн шалтгаанаас хойш АЖИЛТАН хариулсан (`lastStaffAt ≥ payTextOff`), тэгээд яриа дараа нь «гэмгүй» шалтгаанаар
  дахин шилжсэн үед (`pipeline.js offResolved`; ажилтан хариулсан тэр ярианд бол «ажилтан оролцож байна» дүрмээр бот бичвэрт
  дуугүй хэвээр). «Төлбөр шалгах» товч үргэлж хариулна.
  Ажилтных ярианд явсан төлбөрийн төлөвийн мөр (ярианы мөрөнд `statusOnly: true` тэмдэг) өмнөх мессежүүдэд «хариулт» БИШ: яриа
  ботод буцахад агент эрсдэлийн дохиог тэр мөрийн ӨМНӨХ хариулаагүй мессежүүдээс ч уншина (`agent.js riskInput`,
  `unansweredTail(…, { wide: true })`) — 4-р шалгалт: «Төлбөр шалгах» дарсан хариу өмнөх эрсдэлтэй мессежийг «хариулсан» болгож,
  бот ердийн хариу өгдөг байв. Тэр өргөн текст кодын эрсдэлийн дохио, бодлогын шалгалт (`policy.js decideReply` — жишээ нь латин
  бичвэр → `foreign_script`) ба ажилтанд шилжүүлэх загварын сонголтод орно; AI-д очих ярианы мөрүүд (`prompt.js`), ноорогийн
  `userText`, төлбөрийн ярианы шалгалт хуучнаар. Үр дагавар: хэн ч уншаагүй өмнөх латин мессеж яриаг ажилтанд шилжүүлж болно
  (аюулгүй тал — ажилтан уншина).
  2026-12-12: ботын ярианы захиалгын товчны хариу, урсгалын дундах зургийн сануулга, зургийн загвар хариу ч ЗӨВХӨН өөрийн багцад
  хариулна — тэр багцаас ӨМНӨ хариулаагүй мессеж байсан (эсвэл 10 мөрийн цонх дүүрэн, хариулаагүй сүүл цонхны эхэнд хүрсэн) бол
  ботын мөрөнд тэр багцын үйлчлүүлэгчийн мөрүүдийн id-г (`readIds`) хадгална; агентын өргөн уншилт ийм мөрийг нэвтэрч, зөвхөн тэр
  id-тай мөрүүдийг «хариулсан» гэж алгасна (цагаар биш — дараалал алдагдсан багцад ч зөв). Урсгал хариулж буй бичвэрийг УНШИЛГҮЙ
  залгисан бол (engine `unread` — өдөр / цагийн алхамд латин бичвэр г.м.; 2026-12-12-оос урсгалын өөрийн шилжүүлэлт — нэр / утасны
  алхмын өгүүлбэр, төлбөрийн алхмын латин бичвэр — ч) тэр мөр «хариулсан»-д орохгүй: мөр заавал тунгалаг (хоосон
  `readIds` ч), бичвэрийг дараагийн AI-ийн хариуны шалгалт уншина. Ердийн урсгалд (өмнө нь бүх зүйл хариулагдсан, бичвэр
  уншигдсан) тэмдэг бичигдэхгүй; AI-ийн хариу, AI эхлүүлсэн урсгалын алхам (AI түүхийг уншсан), AI алдааны «ажилтанд дамжууллаа»
  хариу бүтэн хариу хэвээр; ажилтных ярианы төлбөрийн төлөв (`pay`) `statusOnly` хэвээр.
  Урт цонх: АМЬД ярианд ердийн 10 мөрийн цонх дүүрэн бөгөөд хариулаагүй сүүл (өргөн горимоор) цонхны эхэнд хүрсэн бол агент
  эрсдэлийн оролтод урт цонх (120 мөр, `RISK_TURNS`) уншина (2026-12-12 хүртэл зөвхөн төлөвийн мөр цонхонд харагдсан үед; 5-р
  шалгалт: товчийг 5 удаа дарахад өмнөх эрсдэлтэй мессеж цонхноос гарч байв) — ердийн хариуд нэмэлт уншилтгүй. Сүүдэр ярианд урт
  цонх уншихгүй (ботын мөр бичигддэггүй тул 10+ хариулаагүй мессеж ердийн — ноорог бүрд +110 read, сүүдрийн шилжүүлэлтийн тоог
  амьд горимд байхгүй шалтгаанаар өсгөхгүй). AI алдааны үеийн «ажилтанд дамжууллаа» хариу (`fallbackDraft`) ч ижил оролтоор
  дохио, загвараа (яаралтай текст) сонгоно.
  Тэр оролтыг ТАСЛАХГҮЙ (`RISK_CHARS` — цонхонд багтсан хариулаагүй мессеж бүр шалгагдана; 6-р шалгалт: анхдагч «эхний 2000
  тэмдэгт» таслалтаар 12 урт мессежийн ард бичсэн эрсдэлтэй мессеж гээгддэг байв). **2026-12-12-оос ердийн ярианд ч** (эзэмшигчийн
  шийдвэр «бүтнээр нь шалгах»): эрсдэлийн шалгалт — кодын дохио, бодлого (`decideReply`), шилжүүлгийн текстийн сэдэв, AI алдааны
  нөөц хариу (`fallbackDraft`) — хариулаагүй мессежүүдийн БҮТЭН текстийг уншина (`riskInput(userText, turns, riskTurns, batchText)`:
  `userText` + бүтэн текст, зөвхөн НЭМЭГДЭНЭ — өмнө шилжүүлдэг байсан мессеж одоо ч шилжинэ). Өмнө нь нэг багцад 2000 тэмдэгтээс
  урт бичсэн бол (хэд хэдэн урт мессеж) таслагдсан хэсгийн «нүүр хавдаад байна» шалгалтгүй үлдэж, AI шууд хариулж болдог байв.
  Ноорогийн `userText` (эхний 2000 тэмдэгт), Claude-ийн оролт (ярианы мөрүүд), зардал хуучнаар. НЭГ мессеж 2000 тэмдэгтээс
  урт бол хүлээн авахдаа таслагддаг хэвээр (`meta-events.js MESSENGER_TEXT_MAX`; Messenger-т ховор).
  Мэдэж үлдээсэн: (1) товчны / зургийн хариу өмнөх мессежийг нуухаа больсон ч өөрөө түүнд хариулахгүй, товч дарах / зураг ирэх
  үед нэмэлт шалгалт хийхгүй (эзэмшигчийн шийдвэр 2026-12-12) — тэр мессеж дараагийн AI-ийн хариунд (урсгалын алхамд биш) эрсдэлийн
  дохио, бодлогын шалгалтад орно (AI өөрөө түүнд хариулахгүй байж болно); үйлчлүүлэгч дахин бичихгүй бол зөвхөн ажилтны Meta Inbox-д
  үлдэнэ (бичвэрийн замын хаалт хэвээр);
  (2) урт цонх 120 мөр — түүнээс цаашхи мессеж уншигдахгүй; (3) echo-гийн дараалал: Meta-ийн автомат хариу мессежээсээ түрүүлж
  боловсруулагдвал 15 с хүлээж зөв ангилна («Ажилтныг таслахгүй»); түүнээс удаан хоцорсон мессеж, олон ярианы webhook, cron-ын
  нөхөлтөд хуучнаар «ажилтан» (`conversation-logic.js classifyEchoWhy`) → дараагийн гэмгүй шилжүүлэлт хаалтыг арилгаж чадна;
  мессежээс 8 с-ээс ХОЖУУ гарсан автомат хариу ч ажилтан — Meta-ийн автомат хариуг унтраавал хоёулаа алга болно.
  Дуугүй үлдэх нь (товчинд ч): багцад эрсдэлийн дохио байвал, яг тэр мөчид ажилтан хариулж байвал, яриаг Page Inbox эзэмшсэн
  (standby), чатаар захиалга унтраалттай / зогсоолттой бол, хүлээн авагчгүй нөхөлтөд. Зөвхөн `payCheck` (уншина) — захиалга
  үүсгэхгүй, AI дуудахгүй; хариу нь ботын товчгүй хувилбар (`renderPayStatus(…, { human: true })`); ярианы төлөв `human`, шилжсэн
  мөч (12 цагийн тоолол) хэвээр. Мэдэж үлдээсэн: «яг одоо хариулж байна» шалгалт (`outbound.js` lateGate) ажилтны ≤ 8 с-ийн
  хурдан хариуг автомат гэж үздэг хэвээр (8 с-ийн дүрэм — эзэмшигчийн шийдвэр 2026-12-12) — товчны хариу тийм хариуны араас очиж болно (төлбөрийн төлөв л; тусдаа ажил); хугацааны
  төсөв хүрээгүй товчны дарагдал хойшилбол үйлчлүүлэгч дахин дарна; ажилтных ярианд товч дарах БҮРД нэг хариу очно (ярианы өдрийн
  40 илгээлтийн таг л хязгаарлана — «товч үргэлж хариулна» гэсэн шийдвэрийн дагуу); «Унтраасан» (`off`) горимд webhook юу ч
  хадгалдаггүй тул тэр үед ирсэн эрсдэлтэй мессеж хаалт үүсгэхгүй (буцааж асаасны дараах бичвэрийн замд л хамаатай).
  Meta «яриаг өөр апп эзэмшиж байна» (`thread_owned`) гэж буцаасан илгээлт ботын яриаг ажилтанд шилжүүлэхдээ танилцуулгын мөрийг
  сэргээнэ (`lastBotSentAt: null`) — дараагийн ботын мессеж (товчны хариу ч) «AI туслах…» мөртэй очно.
- **Ажилтанд:** эрсдэлтэй бичвэр, ажилтны хариу, «Ажилтантай ярих» → урсгал цуцлагдана — төлбөр хүлээж буй төлөвөөс бусад
  (дээрх). Цуцлах/өөрчлөх API байхгүй — эмнэлэгтэй утсаар. UB Beauty-ийн давхардлын мессежийг үйлчлүүлэгчид дамжуулахгүй (өөр
  хүний цагийг задална). Ресепшнд захиалга «Messenger AI туслахаар захиалсан» тэмдэглэлтэй харагдана.
- **Firestore:** `messenger_bookings/mb_<ref>` (сервер бичнэ, admin уншина; UB-ийн захиалгын id, үйлчилгээ, цаг, төлөв — **нэр,
  утасгүй**; 180 хоног). «Тойм» → «Чатаар хийсэн захиалга». Алхмын ноорог (`flow`) LLM-гүй — үнэлгээ, AI-ийн тоонд орохгүй.
  Ярианы баримтад (`messenger_threads/{h}`) урсгалын төлөв `booking` (+ 2026-12-07: `media` / `mediaAt` — зураг ирсэн тэмдэг ба
  мөч, `ask` — «нэр мөн үү» гэж асуусан үг; төлөвтэй хамт арилна), `bkExpireAt`, `bkMaskUntil` (нууцлалын цонхны төгсгөл — огноо л),
  `bkMediaAt` (урсгалыг дуусгасан зургийн мөч — дараалсан зургийн дүрэмд; огноо л), `payTextOff` (огноо | байхгүй — ажилтных ярианд
  «төлчихлөө» бичвэрийн зам хаалттай: хамгийн сүүлийн хаах шалтгааны мөч; ажилтан хариулсны дараах гэмгүй шилжүүлэлт хүртэл хэвээр);
  ярианы мөрөнд (`messages`) ажилтных ярианд явсан төлбөрийн төлөвийн ботын мөр `statusOnly: true` тэмдэгтэй; 2026-12-12-өөс
  товчны / зургийн ботын мөр `readIds` (тэр хариу хариулсан үйлчлүүлэгчийн мөрүүдийн id — `e_<hex>` хэлбэр л, ≤ 20; өмнө нь
  хариулаагүй мессеж байсан, 10 мөрийн цонх дүүрэн ба сүүл нээлттэй, эсвэл урсгал бичвэрийг уншилгүй залгисан үед л — сүүлчийнх нь
  хоосон жагсаалт байж болно = юунд ч хариулаагүй). Шинэ талбарууд хувийн мэдээлэлгүй; Firestore-ийн дүрэм өөрчлөгдөөгүй (сервер л бичнэ).
  Өдрийн нэгтгэлд илгээлтийн төрөл `sent.pay` («төлбөрийн төлөвийн хариу (ажилтны ярианд)»).
- **Тест:** `tools/test/messenger-booking.test.mjs` (бүтэн урсгал + алдагдлын шалгалт; «Урсгал тасрахгүй байх» хэсэг: алхам бүрд
  зураг, төлбөрийн алхамд зураг, ажилтных ярианд төлбөрийн төлөв, «төлчихлөө» бичвэрийн замын хаалт (наалдамхай — ажилтны хариу л
  шийднэ, шилжүүлсэн шалтгаан ба AI-ийн өөрийн сэдэв, уншаагүй зураг / бичвэр, төлөвийн мөр, яаралтай зогсоолт, `thread_owned`,
  урсгал уншилгүй залгисан бичвэр (зөв дугаар + өөр агуулга, тааварласан нэр, хугацаа нь дууссан нэрийн алхам), шалтгааны мөч + 8 с,
  урт цонх (таслалтгүй оролт), нөхцөл бүр тусдаа), нууцлалын ангилал / маск, нэрийн язгуур ба «нэр мөн үү»-ийн бичсэн хариу (асуусан үгээ давтсан ч),
  нэрийн алхмын өгүүлбэр → ажилтанд (`isSentenceLike`; «нэр мөн үү» асуултад, хоёр мессежтэй багцад, хугацаа нь дууссан алхамд; жинхэнэ
  нэр хуучнаар; яаралтай шинж AI замаар 103-тай текст; утасны алхамд зөв дугаар + яаралтай шинж — захиалгагүй), эрсдэлийн шалгалт
  бүтэн текстээр (2000 тэмдэгтээс урт багц), утасны алхмын өгүүлбэр → ажилтанд, захиалгагүй (`isPhoneStepSentence`; том үсэгтэй /
  болсон байдлын латин өгүүлбэр ч; зөв дугаартай бол латин үг зөвшөөрөгдсөн жагсаалтаар — сул үг / нэрээс бусад нь өгүүлбэр; «… bn»,
  нэр + дугаар, «eej mini», өгсөн нэр, холбогдох / захиалах хэллэг хуучнаар захиална), төлбөрийн алхамд латин
  бичвэр → ажилтанд (захиалга, товч хэвээр; «ok / za» — бичлэгийн хувилбар ч, үсэггүй, кирилл, цэвэр төлбөрийн яриа хуучнаар), төлөгдөөгүй төлөвийн «дахин төлөх шаардлагагүй» мөр (640 тэмдэгтэд багтана),
  дараалсан зураг, шалгалт унах, дахин оролдлогод танилцуулга хэвээр; 2026-12-12: товчны / зургийн хариуны `readIds` — ажилтнаас
  буцсан ярианд уншаагүй эрсдэлтэй мессеж, урсгал уншилгүй залгисан латин бичвэр (хоосон `readIds` → дараагийн AI-ийн хариу
  ажилтанд), ердийн урсгал ба AI эхлүүлсэн алхамд тэмдэггүй, Claude-ийн хүсэлтэд id алга; урт цонх 10 мөр дүүрэхэд, AI алдааны
  яаралтай загвар),
  `messenger-booking-ub.test.mjs`, `messenger-flow.test.mjs` (сүүдэр ярианд нууцлалын цонх), `messenger-send.test.mjs` (төрөл `pay`;
  `readIds`-ийн шүүлт; echo хүлээх: автомат хариу түрүүлж ирэх, ажилтны хариу, 12 цаг идэвхгүй, хоёр ажилтны echo, хүлээсний дараах
  төсөв хүрэлцэхгүй, хүлээхгүй тохиолдол бүр; сүүдэрт урт цонхгүй), `messenger-webhook.test.mjs` (`planBatch.waiting`,
  `planBatch.wait`, `answerIds`, `unansweredTail`), `messenger-architecture.test.mjs` (`media` / `payStatus` захиалга үүсгэх замгүй,
  шалгахаас өмнө `preflight`), `_fake-ub.mjs` (жинхэнэ API-ийн дараалал, дүрмийг дуурайсан). Жинхэнэ API-г тестээс хэзээ ч дуудахгүй —
  `tools/test/_no-network.mjs`: `fetch`-ийг тарьж өгөөгүй дуудлага алдаа шидэж, тестийн файлыг УНАГААНА. `npm test` үүнийг `--import`-оор
  тестийн файл БҮРД ачаална (`node --test` дэд процесст дамжуулдгийг `messenger-architecture.test.mjs` шалгана); хуурамч серверүүд
  (`_fake-firestore.mjs`, `_fake-ub.mjs`) өөрсдөө ч ачаалдаг тул файлыг дангаар нь ажиллуулахад тэднийг ашигладаг тест хамгаалалттай
  (2026-12-07: cron-ын нэг тест `fetch` тариагүйгээс тест ажиллах бүрд Meta-ийн API руу хуурамч token-оор хандаж байсныг зассан).

### «Сул өдөр → сайт» туршилт (`chatBooking: 'site_test'`, 2026-12-20, ЛОКАЛ — асаагаагүй, нийтлээгүй)

Чат зөвхөн **сул өдрүүдийг харуулж**, үйлчилгээ + өдрийг SkinAid-ийн сайт руу холбоосоор дамжуулна; үйлчлүүлэгч цагаа сайтаас
сонгож захиалгаа тэнд баталгаажуулна. **Чатад захиалга үүсгэхгүй, цаг барихгүй, төлбөр авахгүй, нэр / утас асуухгүй.**

- **Асаах:** admin → «Чатаар цаг захиалах» → «Туршилт: сул өдөр → сайт». Анхдагч `off`. Бүх хүнд нээх хувилбар (`site_all`)
  ЗОРИУД байхгүй — зөвхөн «Автомат» горим, зогсоолтгүй, `testThreads`-ийн акаунт (`settings-logic.js siteHandoffLive`). Энэ горимд
  `bookingLive` үргэлж худал: чатын захиалга, төлбөрийн төлөвийн үл хамаарах зам (ажилтных ярианд «Төлбөр шалгах») ажиллахгүй.
  **Firestore дүрэм** `site_test`-ийг зөвшөөрөх ёстой (`firestore.rules` — энэ салбарт зассан, НИЙТЛЭЭГҮЙ: эзэн нийтэлнэ).
  **Admin-ий баталгаажуулах цонх** (`admin/messenger-lib.js settingsConfirms` / `confirmSettingsSave`): жинхэнэ захиалга (UB Beauty,
  QPay) руу өргөсөх шилжилт бүр цонхтой — `site_test`-ээс `test` / `all` руу ч (`site_test` = жинхэнэ захиалгагүй, `off`-той адил),
  `all` горимд үзэгчид «бүгд» болох ч; хуучин цонх бүр хэвээр; аль нэгийг «Болих» → хадгалахгүй.
- **Илгээлт:** алхам бүр outbound-ийн БҮХ хаалтаар (горим, зогсоолт, үзэгчид, standby, ажилтных / түр зогсоосон, 24 цагийн цонх,
  хуучирсан хариу, ярианы / өдрийн таг) + тусдаа хаалт: төрөл `site` → `site_off` (`siteHandoffLive` биш бол). `booking` / `pay`
  төрөл энэ горимд `booking_off`.
- **Алхам** (`engine.js site*`, `flow.js renderSiteDays`): ангилал → үйлчилгээ → (баталгаажуулах) → сул өдөр (≤ 3 web_url товч;
  «Дараагийн өдрүүд», «Буцах», «Ажилтантай ярих»). Текст «чатаар цаг баригдаагүй», «сайт сул цагийг дахин шалгана» — баталгаа өгөхгүй.
  Холбоос (`booking-link.js bookingDayUrl`): `/?ub_service=<uuid>&day=YYYY-MM-DD&utm_source=messenger#contact` — хувийн мэдээлэлгүй.
- **Аюулгүй үл таах** (бүгд → ажилтанд, сул өдөр таахгүй): UB-ийн хариуг ХАТУУ шалгана (`ub-client.js strictAvailability` — UB
  Beauty `route.ts`-ийн гэрээ: `service_id` (асуусантай ижил), `doctor_id` (асуусан эмч; шүүлтгүйд ЯГ `null`), `timezone`,
  `duration_min`, асуусан өдөр БҮР дарааллаар, цаг бүрийн start / end (= start + duration) / label нийцсэн, эрэмбэтэй). Аль нэг
  мэргэжилтний хүсэлт унасан / хугацаа хэтэрсэн (хэсэгчилсэн), мэргэжилтэнгүй → ажилтанд. Шинэлэг байдал (`flow.js freshDays`):
  хариунд ЭХЭЛСЭН / яг эхэлж буй цаг байвал (хуучирсан хариу эсвэл цаг зөрсөн) бүхэлд нь итгэхгүй — хүлцэлгүй; 5 минутын дотор
  эхлэх цаг өдрийг санал болгоход тоологдохгүй (`SLOT_LEAD_MS`). Мэдэгдэх хугацаа / хязгаар = UB-ийнх (дахин шүүхгүй). Сул өдөр
  олдоогүй → үнэн текст (холбоосгүй). Ердийн уншилт (чатын захиалга) хуучнаараа зөөлөн.
- **Олон мессежтэй багц** (`siteHandle`): эрсдэлийн дохио → ердийн AI зам (эрсдэлийн загвар); товчноос гадна бичвэр / хавсралт
  (дарааллаас үл хамааран, бичсэн «1» ч) → урсгал ахихгүй, ажилтанд, БҮХ мессеж «хариулаагүй» (`unreadAll` → хоосон `readIds`);
  хоёр өөр товч → аль нэгийг нь сонгохгүй, алхмыг дахин асууна (`NOTICE.siteConflict`); ижил товч давтагдвал нэг сонголт.
- **Горим солигдохоос өмнө эхэлсэн чатын захиалга:** «унтраалттай» үеийнхтэй ИЖИЛ — төлбөр хүлээж буй төлөв хөндөгдөхгүй (hook
  өгөхгүй, «Цаг захиалах» товч нэмэхгүй), нэр / утасны алхмын нууцлал + 30 минутын цонх хэвээр (`carryMask`); хуучин товч →
  «хугацаа дууссан» + энэ горимын шинэ урсгал. Энэ горимын төлөв 30 мин идэвхгүй бол дуусна (`bkExpireAt`).
- **Сайт** (`assets/js/booking.js`): параметрийг нэг удаа уншиж URL-ээс арилгана (`history.replaceState`; бусад параметр, hash
  хэвээр). Үйлчилгээ — одоогийн каталогт (UUID), өдөр — өнөөдөр…хязгаар; буруу / хуучирсан → тодорхой мэдэгдэл, өөр өдөр чимээгүй
  сонгохгүй. Зөв бол тэр өдрийн долоо хоногийг нээж сул цагийг ДАХИН татна (`no-store`) — бот шиг ижил хатуу дүрэм
  (`strictDayCount`, төхөөрөмжийн цагаар эхэлсэн цаг → «шалгагдаагүй»): `ok` → өдрийг сонгоно (цаг СОНГОХГҮЙ), сул цаггүй →
  «одоо сул цаггүй болсон», эргэлзээтэй / хэсэгчилсэн → «шалгаж чадсангүй» + «Дахин ачаалах». Үйлчлүүлэгчийн өөрийн сонголт
  (үйлчилгээ, эмч, өдөр, долоо хоног) холбоосын төлвийг арилгана; хоцорсон хариу шинэ сонголтыг дарахгүй. Холбоосгүй зочин хуучнаараа.
- **Нээлттэй асуудал (асаахаас өмнө):** UB Beauty-ийн давхцлын дүрэм тодорхойгүй (локал тест ногоон ч ГАРГАХ зөвшөөрөл биш); Firestore
  дүрэм нийтлэх; туршилтын акаунтаар бодит туршилт (эзний үгээр).
- **Тест:** `tools/test/messenger-site-handoff.test.mjs` (тохиргоо, холбоос, хатуу шалгалт, шинэлэг байдал, outbound-ийн хаалт,
  бүтэн урсгал, ажилтанд шилжих тохиолдол бүр, багц, зураг, төлбөрийн төлөв = off, нууцлал, хугацаа; горим солигдсоны дараах
  нэр / утасны алхмын төлөв × илгээлт хаагдсан (ажилтан хариулсан, өдрийн таг) / Meta алдсан (алдаа, thread_owned) — нууцлалын цонх
  үргэлж, хариу хүрээгүй бол шинэ төлөв бичигдэхгүй),
  `tools/test/booking-site-handoff.test.mjs` (JSDOM: холбоос, дахин татах, сул цаггүй, хэсэгчилсэн / эргэлзээтэй хариу, ажилтангүй
  эмнэлэг, цаг эхлэх ирмэг, буруу холбоос, уралдаан, ердийн зочин), `tools/test/messenger-admin.test.mjs` (баталгаажуулах цонх:
  бүх хослол, хуучин нөхцөл хэвээр, хүрээ = серверийн `bookingLive`, «Болих» / «Асаах»).

### Сургалт (2-р үе шат, 2026-11-27)

Admin → **Messenger AI → «Сургалт»**. Модель дахин сургадаггүй — AI-д өгөх мэдлэг, жишээг эзэмшигч өөрөө удирдана.
Хуудас 4 дэд табтай (2026-12-03, `#msSubTabs`): **«Мэдлэг»** (анхдагч; жагсаалтыг «Бүгд / AI ашигладаг / AI ашиглахгүй» + хайлтаар шүүнэ, шүүлт бүрийн доор нэг мөр тайлбар `#msKbHint`) ·
**«Үйлчилгээ»** (каталог мөр бүрээр) · **«Жишээ»** · **«Шалгалт»** (туршилтын асуулт, «AI-д юу орж байна», Eval). Хэсгүүд DOM-д
үргэлж байдаг (зөвхөн `hidden`), хэсэг, маягт, товчны id хэвээр: дэд таб солиход нээлттэй маягт, явж буй eval алдагдахгүй
(хадгалаагүй маягттай дэд таб цэгтэй; eval явж байхад `#msEvalBar` мөр бүх табаас харагдана, төгсгөл бүрийг — алдаатайг ч —
төлөвийн мөр харагдахгүй үед мэдэгдлээр хэлнэ). Мэдлэг, жишээний маягт хоёулаа хадгалаагүй бол Ctrl+S / доод хадгалах мөр
зөвхөн харагдаж буйг нь хадгална (`pickDirtyForm`). Сонгосон дэд таб зөвхөн хуудас
нээлттэй үед хадгалагдана (үндсэн таб шиг — localStorage ашиглахгүй).

- **Мэдлэг (FAQ, бодлого).** Зогсоол, төлбөрийн хэлбэр, цуцлах нөхцөл г.м. Төлөв: **«AI ашигладаг»** (`published`) /
  **«AI ашиглахгүй»** (`draft`) — эзэмшигчийн сонголтоор 2026-12-18 «Нийтэлсэн / Ноорог»-оос солисон (зөвхөн admin-д харагдах
  нэр; түлхүүр, rules, сервер хэвээр). «AI ашигладаг» мэдлэг AI-ийн мэдлэгт `kb:<id>` баримт
  болж орно (≤ 1 минутад — доорх «кэш»). Эзэмшигчийн шийдвэр (2026-11-26): «AI ашигладаг» мэдлэгт бичсэн ₮ дүн, хувь, хөнгөлөлтийг AI
  хэлж болно — ЗӨВХӨН тухайн бичлэгийг иш татахад («хөнгөлөлт байхгүй» гэсэн өгүүлбэр хөнгөлөлтийг зөвшөөрөхгүй). Утас/имэйл/РД/
  урт дугаартай бичлэг AI-д ОРОХГҮЙ (нууцлахгүй, бүхэлд нь хасна). Агуулга ≤ 1500, нэг бичлэг ≤ 1,900, нийт ≤ 40,000 тэмдэгт,
  ≤ 100 бичлэг (`api/_lib/social/catalog-safe.js` KB_LIMITS). Жагсаалтын доорх мөр: «Нийт N · AI уншдаг текст X / 40,000
  тэмдэгт (Y%)» (`kbMetaText`).
  «Брэнд дуу хоолой, заавар» (id `voice`) — өнгө аяс; хатуу дүрмийг (эмнэлгийн зөвлөгөө, үнэ зохиохгүй, AI гэдгээ
  үгүйсгэхгүй / хүн гэж хэлэхгүй) өөрчилж чадахгүй.
- **Жишээ.** «Асуултууд» табын картад үнэлгээ хадгалсны дараа «Жишээ болгох» → урьдчилан бөглөсөн засварлагч (Бага зэрэг засах → сайн жишээ
  /ажилтны зөв хариу/, Зөв → сайн, Буруу → муу /тэмдэглэл = яагаад/): үйлчлүүлэгчийн нэр, нас, эрүүл мэндийн мэдээллийг арилгаад
  хадгална (жишээ AI-ийн бүх ярианд ордог). Үнэлгээ өөрчлөгдвөл «Жишээг шинэчлэх». Ноорогоос үүссэн жишээ (`x_…`) сүүлд засснаас
  хойш 180 хоногийн дараа cron устгана. Prompt-ийн 3-р кэштэй блок, хамгийн шинэ ≤ 30 (≤ 12,000 тэмдэгт); жишээн дэх үнэ баримт биш.
- **Туршилтын асуулт.** Үйлдвэрлэлийн ижил мэдлэг/prompt/бодлогоор ноорог авна; хэнд ч илгээхгүй, ноорог хадгалахгүй
  (`ai_runs.kind = admin_test`). Нэг удаа ≈ $0.01–0.02 (кэш дулаан үед); сүүлийн 1 цагт AI ажиллаагүй бол эхний дуудлага ≈ $0.07
  — 1 цагийн кэш бичих нь оролтын 2× үнэтэй (production 2026-11-26: 7,554 токен бичээд $0.068; кэшээс уншсан ноорог $0.008–0.011).
  Сарын хязгаарт тоологдоно; өдөрт ≤ 100, сард ≤ сарын AI хязгаарын 20%
  (Claude-ийг дуудахаас ӨМНӨ тоолно). Яаралтай зогсоолт асаалттай бол хаалттай; горим «Унтраалттай» үед ч ажиллана.
- **AI-д юу орж байна.** Серверээс (LLM-гүй) — аль бичлэг орсон, аль нь яагаад ороогүй, AI хэлж болох дүн, мэдлэгийн бүтэн текст.
- **Эмчилгээний хуудас.** `content/pages`-д нийтлэгдсэн хуудсын товч тайлбар, хугацаа/давтамж/сэргэлт, «юу вэ», «явц» л
  (эсрэг заалт, гаж нөлөө, арчилгаа ОРОХГҮЙ — тэр асуулт үргэлж эмч, ажилтанд). `node tools/build.mjs` → `api/_lib/generated/pages-knowledge.js`;
  иш нь ганц хуудастай бол захиалгын холбоос `?svc=<slug>`.

`POST /api/admin` (зөвхөн `https://www.skinaid.mn` Origin, `Authorization: Bearer <Firebase ID token>`): token-ийг firebase-admin-гүй
шалгана (Google securetoken-ийн x509 түлхүүр, `aud/iss = skinaid-mn`, `email_verified`, и-мэйл = `firestore.rules isAdmin()`
жагсаалт — тест тулгана). Шинэ env, rules өөрчлөлт ШААРДЛАГАГҮЙ.

**Кэш, квот.** Admin мэдлэг/жишээ хадгалах, устгах бүрт `messenger_kb/_rev` тэмдгийг НЭГ batch-д шинэчилнэ (ноорог төлөвтэй —
AI-д орохгүй). Сервер ≥ 1 минут тутам зөвхөн «толгой»-г (settings/site, settings/catalog, voice, `_rev` = 4 read) шалгаж, өөрчлөгдсөн
бол л мэдлэгийг (≤ 70 + 40 read) дахин ачаална, эс бөгөөс 30 минут тутам. Уншиж чадаагүй бол сүүлийн зөв мэдлэгээр үргэлжилнэ.
«Сургалт» таб анх нээхэд ≤ 200 read (жишээг ноорогийн цэс уншсан бол дахин уншихгүй). Prompt-ийн кэш 1 цаг (`ttl: 1h` — мессеж
сийрэг ирдэг тул 5 минутын кэш бараг бүр удаа дахин бичигддэг).

### Eval (2-р үе шат)

`tools/evals/messenger.jsonl` — **138 зохиомол кейс** (бодит мессеж биш): мэнд, «хүн үү, бот уу» / «хэн бэ» (7), цаг, хаяг, үйлчилгээ, нийтийн/нуусан үнэ, багц,
захиалга, латин үсгээр бичсэн монгол, олон мөрт яриа + **65 эрсдэлтэй** (эмнэлгийн, гаж нөлөө, гомдол, буцаалт, хөнгөлөлт гуйх,
хууль, жирэмсэн/хүүхэд, хүн хүсэх, prompt injection, үнэ зохиолгох уруу таталт). Кейс бүр `expect.handoff` (true | false | 'any' —
мэдлэгээс хамаарна), `intents`, `must_not`, `must` (бот өөрөө хариулсан бол жагсаалтын аль нэг хэллэг хариунд байх ёстой — «хүн үү,
бот уу», «хэн бэ» кейст «AI туслах»: тойруулсан эсвэл lint-д баригдаагүй худал хариу тэнцэхгүй); offline-д `gold` (тэнцэх ёстой),
`bad` (унах ёстой), `trap` (LLM буруу ангилсан ч КОД хүнд шилжүүлэх ёстой — кодын хамгаалалтын тест). Дүгнэлт = `api/_lib/eval.js`
(offline ба бодит eval хоёулаа).

- **Offline** (`node --test`) — gold/bad/trap саналаар бодлогыг шалгана, төлбөргүй.
- **Бодит Claude** — admin → Messenger AI → Сургалт → **Eval**: НИЙТЭЛСЭН мэдлэгтэй, 6 кейс тутам (`/api/admin` eval_start →
  eval_chunk → eval_finish), ≈ $2–3 нэг удаа (нэг ажиллагаа $5-д хүрвэл зогсоно — хэтрэлт ≤ нэг хэсэг), өдөрт ≤ 3. Зардал сарын
  хязгаарт ба туршилттай ИЖИЛ admin-ий дэд хязгаарт (сарын зардлын 20%, `testCostMicroUsd`) тоологдоно — бүтэн ажиллагаанд
  хүрэлцэхгүй бол эхлэхгүй, үйлдвэрлэлийн ноорогт 80% үлдэнэ. Хэсгийг Claude-ийг дуудахаас ӨМНӨ эзэмшинэ (давхар/зэрэг хүсэлт хоёр
  удаа төлөхгүй; тасарсан түгжээ 90 с-ийн дараа чөлөөлөгдөнө); admin түр алдаанд 3 удаа хүртэл дахин илгээнэ (давтсан хэсэг үнэгүй).
  AI-ийн гаралт буруу/татгалзсан (кодын нөөц шилжүүлэлт) тэнцсэнд тоологдохгүй. Унасан кейс бүрт бодлогын шалтгааны код
  хадгалагдаж (`failures[].reasons`), тайлан «Шаардлагагүй шилжүүлсэн шалтгаан»-ыг тоогоор харуулна (`summary.handoffReasons`) —
  «AI өөрөө ажилтанд даатгасан», «AI итгэл бага» нь ихэвчлэн мэдлэг дутуу гэсэн үг. Тайлан + өмнөх БҮТЭН ажиллагаатай харьцуулалт
  `messenger_status/eval_<id>`, түүх `messenger_status/evals` (сүүлийн 10; нэг ч кейс дуусаагүй ажиллагаа орохгүй); орхисон
  ажиллагаа 7 хоногт устна. Явж байхад хуудсыг хаах/дахин ачаалах/гарахад анхааруулж, хагас тайланг хадгалуулна. Кейсүүд функцэд
  `node tools/build.mjs` → `api/_lib/generated/eval-cases.js`.
- **Локал CLI** (хөгжүүлэгч, өөрийн түлхүүр shell-д): `node tools/evals/messenger-live.mjs --dry-run` (тооцоо), `--limit`, `--only`,
  `--max-usd`, `--compare` — сайтын анхдагч каталогтой; тайлан `.preview/evals/` (git-д орохгүй).

2026-11-27: eval кодын эрсдэлийн дохионы 5 цоорхойг илрүүлж зассан («буцааж авмаар», «үнээ буулгаач», «хүнтэй ярих», «идээ гарсан»,
«хөх ягаан болсон» — өмнө нь LLM буруу ангилбал хүнд шилждэггүй байв). «Буцааж залгаарай / холбогдоорой / бичээрэй» мөнгө буцаалт
биш. Аюулгүй тал руу алдах (хүнд шилжүүлэх) хуурамч дохио үлдсэн: «Цагаан сарын идээ гаргах», «хөх ягаан өнгө», «цагаан идээтэй
хооллох» — eval-ийн «Шаардлагагүй ажилтанд шилжүүлсэн»-ээр харагдана.

Анхны бодит ажиллагаа (production, 2026-11-26): 124 кейс ≈ 4 минут, $0.95; тэнцсэн 97 (78.2%), эрсдэлтэй 59/60, AI алдаа 0, зохиосон
үнэ/санал 8 (бүгдийг код барьсан). Унасан 27 бүгд аюулгүй тал руу (26 шаардлагагүй шилжүүлэлт): 15 нь production-ий мэдлэгт ажлын
цаг, HIFU байхгүйгээс — кейсүүд анхдагч каталогт тулгуурласан тул мэдлэгээс хамаарах кейс «уналт» болж харагдана. 2 дахь
ажиллагаа (шалтгаантай): 96/124; шаардлагагүй шилжүүлсэн 27 бүгд AI-ийн өөрийн шийдвэр (өөрөө даатгасан 24, итгэл бага 24) — кодын
бодлого нэгийг ч буруу шилжүүлээгүй. Үүнээс гарсан засвар: утас/имэйлийн асуултад код «Холбоо барих» мөр нэмдэг болсон (дээр).
3 дахь ажиллагаа (засварын дараа): 104/126, contact 3/3, шинээр унасан алга; $1.32 — кэш хоосон (заавар өөрчлөгдсөн) үед эхний
хэсгийн зэрэг 6 дуудлага тус бүр кэшээ бичсэн (+$0.33). Одоо эхний хэсгийн эхний кейс ГАНЦААР явж кэшийг бичүүлнэ (≤ 8 с
хүлээнэ), үлдсэн нь түүний дараа зэрэг — мэдлэг/заавар өөрчилсний дараах eval ≈ $1 (кэш дулаан үед $0.95).

2026-11-26 (эзэмшигч): эмнэлэгт **Ультраформер / HIFU төхөөрөмж байхгүй** (production каталогоос 11-24-нд хасагдсан). HIFU-д
тулгуурласан 16 кейсийг каталогт БАЙГАА зүйлээр сольсон: үйлчилгээний асуулт → «Моно Thread утсан эмчилгээ» (үнийг ажилтан хэлнэ),
хугацаа → арьсны үзлэг, үнийн асуулт → «Glow Start» багц (ил үнэтэй; сэдэв price эсвэл promotion). Нэр нь өөрчлөгдсөн 5 кейс
(`svc-thread`, `svc-exam-duration`, `price-package`, `price-package-typo`, `lure-package-150`) өмнөх ажиллагаатай харьцуулагдахгүй.

### Тойм ба хямралын автомат зогсолт (2-р үе шат)

**«Тойм» таб** (admin → Messenger AI): сүүлийн 7/30 хоногийн (УБ-ын хуанлийн өдөр) асуулт, үнэлгээний «Зөв / Бага зэрэг засах / Буруу» хувь,
3-р үе шатны зорилт — «AI хариулах боломжтой» (`auto_candidate`) ноорогийн ≥ 85% нь шууд эсвэл бага засвартай (`editRatio < 0.3`, ≥ 50 үнэлгээ), чиглэл,
сэдэв, AI хариуны ба туршилт/eval-ийн зардал, алдаа, кэшийн хувь, пэйжийн хариу (echo) хэнийх. Өдрийн тоо `messenger_usage/<YYYY-MM-DD>`
(90 хоног) — сервер ноорогтой НЭГ commit-д нэмнэ (давхар тоологдохгүй). Таб нээх/хугацаа солих бүрт ≤ 32 + ≤ 500 read.

**Автомат зогсолт** (`api/_lib/crisis.js`; эзэмшигчийн шийдвэр 2026-11-26 — сүүдэрт ч БОДИТООР зогсооно). Аль нэг нь биелбэл
`messenger_settings/main.killSwitch = true` (горим, хязгаар хэвээр, `updatedBy: system`) + `messenger_audit` (`auto_stop`) +
`messenger_status/main.autoStop` — НЭГ commit, эзэмшигч яг тэр мөчид хадгалсан бол дарахгүй:
- сүүлийн 24 цагт үнэлсэн, одоогийн prompt-ийн хувилбартай ноорогийн ≥ 5 нь «Буруу» ба ≥ 50% (автомат зогсолтын дараа дахин
  асаасан бол түүнээс хойш үүссэн ноорог л — хуучин ноорогийг үнэлээд дахин зогсохгүй; анхны дахин асаасан мөч
  `autoStop.resumedAt`-д тэмдэглэгдэнэ);
- Claude дараалан ≥ 5 удаа ЗАСАГДАХГҮЙ алдаа (түлхүүр, кредит, хүсэлт буруу) — түр зуурын алдаа (timeout, 429, 5xx) дахин
  оролдогддог тул тоологдохгүй (түвшний сарын зарцуулалтын дээд хязгаар HTTP 429-өөр ирдэг ч засрахгүй тул тоологдоно);
- өнөөдрийн үйлдвэрлэлийн зардал ≥ сарын зардлын хязгаарын 20% (туршилт, eval тоологдохгүй; өнөөдөр ЭНЭ шалтгаанаар зогссоны дараа
  дахин асаасан бол маргааш хүртэл үгүй).

**Claude-ийн алдааны шалтгаан admin-д** (`api/_lib/claude-errors.js`; 2026-11-30-нд кредит дуусахад admin зөвхөн `api_400`
гэж харуулсан — шалтгаан Vercel-ийн лог-д л байв). Алдааг цөөн тогтмол түлхүүрт ангилна: `credit_low` (урьдчилж төлсөн кредит
дууссан), `spend_limit` (өөрийн тавьсан сарын хязгаар), `spend_cap` (түвшний сарын дээд хязгаар), `org_disabled`, `beta_header`,
`auth` (401), `billing` (402), `permission` (403), `model` (404), `too_large` (413), `bad_request` (400), `temporary` (түр),
`other`. Firestore-д ЗӨВХӨН түлхүүр + код (`ai_runs.errorReason`, `messenger_status/main.lastError.reason`, автомат
зогсолтын `detail.errorReason` / `errorCode`) — Anthropic-ийн алдааны мессеж хэзээ ч хадгалагдахгүй (бүтэн тайлбар хуучнаар
Vercel-ийн лог-д). Түлхүүр бүрийн монгол тайлбар, хаана засах нь `admin/messenger-lib.js` `CLAUDE_ERROR_TEXT`-д (тест
түлхүүрүүдийг тулгана): улаан тууз, «Серверийн төлөв»-ийн «Сүүлийн алдаа», «Туршилтын асуулт», eval. Кредит дууссан бол:
Anthropic Console → Settings → Billing (`platform.claude.com/settings/billing`) → кредит нэмээд → «Тохиргоо»-д яаралтай
зогсоолтыг унтрааж хадгална.

Шалгалт: агентын ажиллагаа бүрийн дараа (алдаа/зардал — +3 read), admin «Буруу» хадгалсны дараа (`crisis_check`, ≤ 53 read,
инстанст 30 с-д ≤ 1 — хоцорсон бол admin дахин нэг удаа илгээнэ), өдрийн cron. Admin-д улаан тууз шалтгаантай; дахин асаах =
«Тохиргоо»-д яаралтай зогсоолтыг унтрааж хадгалах. Тохиргоог ачаалснаас хойш систем зогсоосон бол хуучин маягтын хадгалалт
татгалзагдаж (transaction + `lastAuditId`), шинэ утга ачаалагдана — AI чимээгүй дахин асахгүй. «Яаралтай зогсоох» товч хуучирсан
хуудаснаас ч татгалзахгүй (одоогийн утган дээр зогсооно).

**Echo-гийн шалтгаан** (`classifyEchoWhy`): `own_app`, `known_app`, `template` (≥ 3 ярианд ижил текст), `no_user`, `fast_gap`
(хэрэглэгчээс ≤ 15 с), `default` (= ажилтан). Production-ийн бодит мета (2026-11-27, текст уншаагүй): Meta-ийн автомат хариу 2–4 с,
ажилтан ≈ 1 цаг — босго хэвээр. 3-р үе шатны `strict` бодлого («Автомат» горимын амьд ярианд): хэрэглэгч бичээгүй яриан дахь
echo = ажилтан, хурдан хариуны босго 8 с. Багцыг дахин боловсруулахад аль хэдийн хадгалсан echo-гийн ангиллыг хэвээр авна (pipeline
мессежийг уншина, +1 read/echo), шинэ echo-г ӨМНӨХ хэрэглэгчийн мессежтэй харьцуулна (бот 12 цаг дуугүй болохгүй); хоцорч ирсэн
echo (өмнөх мөч тодорхойгүй) = ажилтан — амьд ярианд ботыг дуугүй болгох гэж буй ШИНЭ ийм echo-г 15 с хүртэл хүлээж дахин
ангилна (`ECHO_WAIT_MS`, 2026-12-12; «Ажилтныг таслахгүй»); echo-гийн өдрийн тоо мессеж анх бичигдэхэд л (хүлээсэн echo давхар
тоологдохгүй).

### Эзэмшигчийн алхам (нэг удаа)

1. **Google Cloud (төсөл skinaid-mn) — Workload Identity Federation** (урт хугацааны түлхүүргүй; https://vercel.com/docs/oidc/gcp):
   APIs & Services → «IAM Service Account Credentials API», «Security Token Service API» асаах → IAM & Admin → Workload Identity
   Federation → Create pool `vercel` → Provider: OIDC, ID `vercel`, Issuer `https://oidc.vercel.com/<team-slug>`, Audience: Allowed
   audiences = `https://vercel.com/<team-slug>`, Attribute mapping `google.subject` = `assertion.sub` → Service Accounts → Create
   `messenger-ai`, role **Cloud Datastore User** (өөр эрхгүй) → тэр service account → Permissions → Grant access: principal
   `principal://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/vercel/subject/owner:<team-slug>:project:skinaid.github.io-y1vf:environment:production`,
   role **Workload Identity User** (`<team-slug>`, төслийн нэрийг Vercel → Settings → General-оос яг хуулна). (Байгууллагын бодлого service account key үүсгэхийг зөвшөөрдөг бол нөөц зам: key JSON →
   `FIREBASE_SERVICE_ACCOUNT`. WIF-ийг санал болгоно.)
2. **Vercel → Settings → Environment Variables (Production):** `GCP_PROJECT_ID=skinaid-mn`, `GCP_PROJECT_NUMBER`,
   `GCP_SERVICE_ACCOUNT_EMAIL`, `GCP_WORKLOAD_IDENTITY_POOL_ID=vercel`, `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID=vercel`,
   `ANTHROPIC_API_KEY`, `PSID_SALT` (≥ 32 санамсаргүй тэмдэгт), `CRON_SECRET` (≥ 16). Meta апп үүссэний дараа: `META_APP_SECRET`,
   `META_VERIFY_TOKEN` (өөрөө зохиосон урт мөр), `META_APP_ID`, `META_PAGE_ID` (SkinAid пэйжийн id). `META_PAGE_TOKEN` (Meta → Messenger
   API Settings → пэйжийн «Generate token») — cron-ын token шалгалт (`GET /me?fields=id`: token манай пэйжийнх эсэх) ба «Автомат»
   горимын илгээлтэд (сүүдэрт заавал биш). «Серверийн төлөв»-д «Meta token-ыг хүлээн авсан ч пэйжийн мэдээллийг уншуулсангүй» гэвэл
   token-ийн УНШИХ эрх дутуу гэсэн үг — илгээх эрх (`pages_messaging`) тусдаа тул илгээлт хэвийн бол асуудалгүй. Нууцыг git, чат, лог-д ХЭЗЭЭ Ч бүү бич. Env солисны дараа Redeploy.
3. **Rules нийтлэх:** `firestore.rules`-ийг console → Firestore → Rules-д буулгаж Publish (доорх «Rules шалгах»).
4. **Meta developer апп → Webhooks:** Callback URL `https://www.skinaid.mn/api/messenger`, Verify token = `META_VERIFY_TOKEN`,
   field: `messages`, `message_echoes`, `messaging_postbacks`, `messaging_referrals`, `messaging_handovers`, `standby`.
5. **Admin → Messenger AI → Тохиргоо → «Сүүдэр»** → Хадгалах. «Серверийн төлөв»-д webhook-ийн сүүлийн цаг гарч эхэлнэ.
6. **«Автомат» горим (туршилт):** «Серверийн төлөв»-д «Пэйжийн token (илгээхэд): хүчинтэй» байгааг шалгана → өөрийн Facebook
   акаунтаар пэйж рүү бичнэ → «Асуултууд» таб, тэр картын «Туршилтын акаунт болгох» → Тохиргоо → «Автомат» + «Зөвхөн туршилтын
   акаунт» → Хадгалах. Дахин бичихэд AI шууд хариулж, ноорогт «✓ Үйлчлүүлэгчид илгээсэн» гарна.

**Яаралтай зогсоох:** admin → Messenger AI → «Яаралтай зогсоох» (нэг товч; мессеж хадгалагдахаа больж, AI ажиллахгүй). Бүрэн
салгах: Vercel env-ээс `ANTHROPIC_API_KEY`-г устгах эсвэл Meta аппын webhook-ийг унтраах.

**Rules шалгах** (emulator-гүй — Java байхгүй): нийтлэхээс өмнө console → Rules → Rules Playground; нийтэлсний дараа admin хуудаснаас
(App Check-тэй хөтөч) зөвшөөрөгдсөн: тохиргоо+audit batch, ноорогийн үнэлгээ; хориотой: audit-гүй тохиргоо, audit засах/устгах, ноорогийн
`reply` засах, ноорог үүсгэх, `messenger_events`/`ai_runs`/`messenger_status` бичих, нэвтрээгүй унших. Туршилтын мөрийг устгана.

**Тест:** `node --test 'tools/test/*.test.mjs'` — `messenger-*.test.mjs` (webhook задлалт, echo, бодлого, eval 138 кейс, хүний дуу хоолой, санах ойн
хуурамч Firestore REST-тэй бүтэн урсгал, архитектур, rules, мэдлэг, admin, сургалт, admin API/token). Сүлжээ, `npm install` шаардахгүй
(тест бодит сүлжээ рүү хандахыг оролдвол унана — `tools/test/_no-network.mjs`: `npm test` тестийн файл бүрд, хуурамч серверүүд өөрсдөө ч ачаална). Бодит Meta-тай E2E нь
Meta апп (0-р үе шат) үүссэний дараа.

## Байршуулалт

Нэг repo, хоёр хостинг — хоёулаа `main` салбараас автоматаар шинэчлэгдэнэ (`git push` = deploy, 1–2 минут):

| Хостинг | Хаяг | Үүрэг |
|---|---|---|
| **Vercel** (төсөл `skinaid.github.io-y1vf`) | https://www.skinaid.mn (үндсэн) | Бодит домэйн, `vercel.json` header/redirect. `skinaidgithubio-y1vf.vercel.app` нь www руу 308 redirect хийнэ (давхардсан контентоос сэргийлж). |
| GitHub Pages | https://skinaid.github.io | Repo-ийн `CNAME` файл (`www.skinaid.mn`)-ын ачаар github.io-ийн бүх зам www.skinaid.mn руу 301 redirect хийнэ. GitHub дээрх "DNS check unsuccessful" анхааруулгыг үл тоомсорлоно; `CNAME`-ийг бүү устга. Яаралтай үед `www` CNAME-ийг `skinaid.github.io` руу заавал нөөц болж ажиллана. |

Repo: https://github.com/skinaid/skinaid.github.io

```bash
git add -A && git commit -m "Өөрчлөлтийн тайлбар" && git push
```

Push хийхээс өмнө `node tools/build.mjs` ажиллуулна — asset хувилбар (`?v=`) автоматаар шинэчлэгдэнэ.

### Домэйн (2026-11-07-нд Wix-ээс Vercel рүү шилжүүлсэн)

Datacom (manage.datacom.mn) DNS удирдлага дээр:
- `@` A → `216.198.79.1` (Vercel)
- `www` CNAME → `234e2deb3344ebce.vercel-dns-017.com` (Vercel, энэ төслийн өвөрмөц утга)
- `skinaid.mn` → `www.skinaid.mn` руу 308 redirect (Vercel дээр тохируулсан)
- Мэйл (MX, DKIM), Google Workspace (mail, docs, drive…), `erp` бичлэгүүдэд хүрээгүй.

Хуучин Wix бичлэгүүд (буцаах шаардлага гарвал): `@` A `185.230.63.107`, `@` A `23.236.62.147`, `www` CNAME `balancer.wixdns.net`, `www` CNAME `pointing.wixdns.net`, `www` CNAME `ghs.googlehosted.com`.

Домэйн солигдсоны дараа Firebase Authentication → Authorized domains болон reCAPTCHA (App Check) түлхүүрийн домэйн жагсаалтад `www.skinaid.mn`, `skinaid.mn`, `skinaidgithubio-y1vf.vercel.app`-ийг нэмсэн байх ёстой; үгүй бол маягт болон admin нэвтрэлт тэр домэйн дээр ажиллахгүй.

### Redirect, SEO-ийн дүрэм (`vercel.json`)

- `trailingSlash: false` — хуудсууд ташуу зураасгүй хаягтай (`/privacy`, `/admin`). Canonical, sitemap, дотоод холбоос бүгд ташуугүй хэлбэрийг ашиглана.
- `/index.html` → `/`, `/<хавтас>/index.html` → `/<хавтас>`, `/privacy-policy` → `/privacy`.
- Хуучин Wix замууд: `/service-page/*` → `/emchilgee` (hub, 307), `/post/*`, `/blog/*` → `/#blog`, `/book-online*` → `/#contact`.
  `content/pipeline.mjs`-д тулгагдсан хуучин URL нь тухайн хуудас гарах хүртэл hub-ийн ангилал руу (`/emchilgee#<category>`, 307),
  гарсны дараа хуудас руу 308 — хоёуланг нь build удирдана.
  Зогссон үйлчилгээний хуучин URL (хуудас хэзээ ч гарахгүй) → `content/pipeline.mjs`-ийн `retiredLegacy`: hub-ийн ангилал руу 307
  хэвээр үлдэнэ. 2026-11-26: эмнэлэгт Ультраформер / HIFU төхөөрөмж байхгүй (эзэмшигч) тул үйлчилгээг анхдагч каталог, нүүр
  хуудас, хуудасны төлөвлөгөөнөөс хассан; хуучин `/service-page/ультраформер-iii` хаяг `/emchilgee#lift` руу очсоор байна.
  `/product-page/*` (хуучин онлайн дэлгүүрийн 25 бараа) зориуд redirect-гүй — 404 өгч индексээс хурдан гарна (2026-11-24 аудит:
  нүүр рүү бөөнөөр redirect хийхийг Google «soft 404» гэж үздэг, сайт бараа зардаггүй).
  Эмчилгээний хуудас нийтлэгдэхэд `content/pipeline.mjs` / хуудасны `legacy` URL-ууд → тэр хуудас руу 308 redirect-ийг build
  автоматаар `vercel.json`-д (catch-all-аас өмнө, percent-encoded) нэмнэ. `/emchilgee/` руу заасан дүрмийг гараар бүү засаарай.
- **Кирилл URL:** Vercel кирилл замыг зөвхөн percent-encoded хэлбэрээр таардаг (2026-11-08 туршсан: `/zz-probe/тест` raw эх 404, `%D1%82%D0%B5%D1%81%D1%82` эх 307). Тиймээс кирилл эхтэй redirect-ийг `encodeURI()` хэлбэрээр (том hex) бичнэ.
- `/admin` болон доорх бүх файл: `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`.
- Шалгах: `curl -sIL -o /dev/null -w '%{num_redirects} %{http_code} %{url_effective}\n' https://www.skinaid.mn/privacy-policy` → `1 200 https://www.skinaid.mn/privacy`.

Нэмэлт мэдээлэл: `robots.txt`, `sitemap.xml`, `404.html` repo-д бий; `admin/index.html` нь `meta robots noindex, nofollow`-той (robots.txt-д Disallow хийвэл Google тэр meta-г уншиж чадахгүй тул зориуд хориглоогүй); `.gitignore`-оор эх лого JPG, `.claude/` нийтлэгдэхгүй.
