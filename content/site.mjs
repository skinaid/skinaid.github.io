// SKIN AID — эмнэлгийн баталгаатай мэдээлэл (NAP). tools/build.mjs нь эндээс
// JSON-LD (schema.org) үүсгэнэ. Зөвхөн баталгаажсан баримт бичнэ: мэдэхгүй
// утгыг null үлдээ — build түүнийг JSON-LD-д оруулахгүй (зохиомол утга бичихгүй).

export const site = {
  origin: 'https://www.skinaid.mn',
  name: 'SkinAid',
  alternateName: ['Skin Aid', 'Скин Эйд', 'SkinAid арьсны өвчин, гоо заслын эмнэлэг', 'Skin Aid Clinic'],
  legalName: 'Eco Beauty Nature LLC',
  description:
    'Улаанбаатар дахь арьсны өвчин, гоо заслын эмнэлэг. 2007 оноос хойш батга, сорви, нүхжилт, нөсөө, ' +
    'үрчлээний эмчилгээ, лазер, тарилга, арьс чангалах үйлчилгээг эмчийн үзлэгт үндэслэн үзүүлдэг.',
  telephone: '+97676000505',
  // Сайтын header/footer-т (tools/lib/layout.mjs) харагдах хэлбэрүүд
  phone: { tel: '+97676000505', display: '7600-0505', intl: '+976 7600-0505' },
  email: 'info@skinaid.mn',
  foundingDate: '2007',
  logo: '/assets/img/logo.png',
  images: ['/assets/img/og-image.jpg', '/assets/img/photos/about-main.jpg', '/assets/img/photos/hero.jpg'],
  address: {
    streetAddress: 'Чингэлтэй дүүрэг, Тэнгис кино театрын автобусны буудлын баруун талд, KFC-тэй байр, Caffe Bene хаалгаар, 5 давхар',
    addressLocality: 'Улаанбаатар',
    postalCode: '15141',
    addressCountry: 'MN',
  },
  // Google Maps-ын «Skin Aid Clinic» газрын pin ба CID (2026-11-24-нд Maps-аас уншсан; профайл хараахан
  // эзэмшигчгүй). Эзэмшигч профайлаа баталгаажуулж pin-ийг зөөвөл энд болон index.html-ийн газрын зургийг шинэчилнэ.
  geo: { latitude: 47.9221462, longitude: 106.9041337 },
  hasMap: 'https://maps.google.com/?cid=3087328456326780587',
  // Ажлын цаг — эзэмшигч 2026-11-29-нд баталгаажуулсан: 7 хоногийн өдөр бүр 09:00–19:00, цайны цаг 12:00–13:00
  // (JSON-LD-д цайны цагийг завсарлага болгон хоёр завсраар бичнэ: 09:00–12:00, 13:00–19:00).
  // openingHours → JSON-LD (openingHoursSpecification); hoursText → index.html-ийн data-site="hours" мөр (build --check тулгана).
  // Цаг өөрчлөгдвөл ГУРВАН газар зэрэг шинэчилнэ: энэ хоёр мөр, index.html-ийн мөр, мөн /admin/ → Тохиргоо → «Ажлын цаг»
  // (settings/site.hours — сайтын харагдах текст болон Messenger AI-ийн мэдлэг тэндээс уншина).
  openingHours: [
    { days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], opens: '09:00', closes: '12:00' },
    { days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], opens: '13:00', closes: '19:00' },
  ],
  hoursText: 'Өдөр бүр 09:00–19:00 (цайны цаг 12:00–13:00)',
  // priceRange: catalog-defaults.js-ийн үйлчилгээ + багцын үнээс tools/lib/schema.mjs priceRange() тооцно
  currenciesAccepted: 'MNT',
  paymentAccepted: 'Storepay, Pocket',
  areaServed: 'Улаанбаатар',
  sameAs: ['https://www.facebook.com/Skinaid.mn', 'https://www.instagram.com/skinaid.mn'],
  // Messenger-ээр бичих холбоос (index.html-ийн «Холбоо барих» хэсэг, /holboo-barih)
  messenger: 'https://m.me/Skinaid.mn',

  // Эмчилгээний хуудас бүрийн төгсгөлд (tools/lib/pages.mjs)
  medicalDisclaimer: 'Энэ мэдээлэл ерөнхий танилцуулга бөгөөд эмчийн үзлэг, зөвлөгөөг орлохгүй. Эмчилгээ танд тохирох эсэх, ' +
    'эрсдэл, хүлээгдэх үр дүнг эмч таны арьсыг үзсэний дараа тайлбарлана.',

  // Footer (tools/lib/layout.mjs)
  addressShort: 'Чингэлтэй дүүрэг, Тэнгис кино театрын хажууд, KFC-тэй байр, 5 давхар',
  footerAbout: 'Арьсны өвчин, үрчлээ, гоо засал, батганы үрэвсэл, сорви, нүхжилтийн цогц эмчилгээ. 2007 оноос хойш Улаанбаатар хотод.',
  // Footer «Эмчилгээ» багана: page нийтлэгдсэн бол /emchilgee/<page>, үгүй бол hub-ийн ангилал
  // (/emchilgee#<hub>, hub нийтлэгдсэн үед), үгүй бол нүүрний #treatments.
  footerTreatments: [
    { label: 'Батга эмчилгээ', page: 'batga', hub: 'acne' },
    { label: 'Сорви, нүхжилт', page: 'batganii-sorvi', hub: 'scar' },
    { label: 'Тарилга эмчилгээ', page: null, hub: 'inject' },
    { label: 'Лазер, гэрлэн эмчилгээ', page: null, hub: 'laser' },
    { label: 'Арьс чангалах', page: null, hub: 'lift' },
    { label: 'Дусал эмчилгээ', page: null, hub: 'iv' },
  ],
};

// Байнгын, индекслэгдэх хуудсууд. Эмчилгээний хуудсууд (/emchilgee/…) болон hub-ийг
// tools/build.mjs нь content/pages/-аас нэмж тооцно. path нь ташуу зураасгүй.
// render: build бүхлээр нь үүсгэдэг хуудас (текст: content/static-pages.mjs, загвар: tools/lib/pages.mjs) — гараар бүү засаарай.
// Шинэ хавтас нэмбэл deployment/public-files.mjs-д ч нэмнэ (эс тэгвээс production дээр 404; build --check шалгана).
export const corePages = [
  { path: '/', file: 'index.html', jsonld: 'home' },
  { path: '/privacy', file: 'privacy/index.html' },
  { path: '/holboo-barih', file: 'holboo-barih/index.html', render: 'contact', label: 'Холбоо барих' },
  { path: '/une', file: 'une/index.html', render: 'prices', label: 'Үнийн жагсаалт' },
];

// Индекслэгдэхгүй ч asset хувилбар тавигдах HTML файлууд.
export const otherHtml = ['404.html', 'admin/index.html', 'admin/online/index.html', 'online-uzleg/asuumj/index.html'];
