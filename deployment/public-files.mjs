// Vercel-ийн гаралт (dist/)-д хуулагдах root-ийн файл, хавтас (deployment/build.mjs).
// Шинэ хуудасны хавтсыг энд нэмэхгүй бол локалд ажиллах ч production дээр 404 болно — tools/lib/check.mjs
// (`node tools/build.mjs --check`) индекслэгдэх хуудас бүрийг энэ жагсаалттай тулгана.
export const PUBLIC_FILES = [
  'assets', 'admin', 'privacy', 'emchilgee', 'holboo-barih', 'une', 'online-uzleg',
  'index.html', '404.html', 'robots.txt', 'sitemap.xml', 'favicon.ico',
];
