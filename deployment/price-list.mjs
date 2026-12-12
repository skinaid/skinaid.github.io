// Үнийн жагсаалтын (/une) HTML — НЭГ эх сурвалж. tools/build.mjs (статик; assets/js/catalog-defaults.js) ба
// deployment/build.mjs (deploy үеийн bake; Firestore settings/catalog) хоёулаа үүнийг дуудна. tools/ Vercel-д
// байршдаггүй тул энд байрлана (offers.mjs-ийн адил).
//
// Зөвхөн нэр, хугацаа, үнэ: каталогийн тайлбарыг (үр дүнгийн тухай өгүүлбэртэй) энд харуулахгүй. Үнийг каталогт
// бичсэн хэлбэрээр нь («₮80,000-с» г.м.) өөрчлөлгүй гаргана. Нуусан (hidden) мөрийг дуудагч нь шүүж өгнө.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const text = (x) => (typeof x === 'string' ? x.trim() : '');

export const PRICE_LIST_ID = 'priceList';
export const NO_PRICE = 'Үзлэгийн дараа тодорхойлно';
export const OTHER = { key: 'busad', label: 'Бусад үйлчилгээ' };

/**
 * Каталогийн тайлбарын «Үнэ: 1 утас тутамд.» өгүүлбэрийн нэгж («1 утас тутамд») — үнийн хажууд гарна, эс тэгвээс
 * нэгжийн үнэ бүтэн эмчилгээний үнэ мэт уншигдана. Зөвхөн «… тутамд» хэлбэр; тайлбараас өөр юу ч авахгүй.
 */
export function unitNote(d) {
  const m = typeof d === 'string' ? d.match(/(?:^|[.!?]\s+)Үнэ:\s*([^.!?₮]{1,40}?тутамд)\s*(?:[.!?]|$)/u) : null;
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function rowHTML(name, t, p, note) {
  return '<tr><th scope="row">' + esc(name) + (t ? ' <span class="meta">· ' + esc(t) + '</span>' : '') + '</th>' +
    '<td>' + esc(p || NO_PRICE) + (note ? ' <span class="meta">' + esc(note) + '</span>' : '') + '</td></tr>';
}

/**
 * Харагдах мөрүүдийг ангиллаар бүлэглэнэ. /une (энэ файл) ба /emchilgee (hub-list.mjs) хоёулаа ҮҮГЭЭР бүлэглэдэг тул
 * нэг каталогоос хоёр хуудсанд яг ижил ангиллууд гарна — /une-ийн `/emchilgee#<key>` холбоос бүрийн буух хэсэг
 * hub дээр заавал байна. Нэргүй мөр, мөргүй ангилал гарахгүй.
 * @param cats  { key: 'Ангиллын нэр' } — дараалал нь хуудасны дараалал
 * @param rows  каталогийн харагдах мөрүүд { id, c, n, d, t, p, v? }
 * @returns {{ key: string, label: string, known: boolean, rows: object[] }[]}
 */
export function catalogGroups(cats, rows) {
  const list = (Array.isArray(rows) ? rows : []).filter((t) => t && text(t.n));
  const known = Object.keys(cats || {});
  const groups = known.map((key) => ({ key, label: cats[key], known: true, rows: list.filter((t) => t.c === key) }));
  // Ангилал нь танигдаагүй мөрийг чимээгүй хаяхгүй — төгсгөлд тусад нь
  groups.push({ ...OTHER, known: false, rows: list.filter((t) => !known.includes(t.c)) });
  return groups.filter((g) => g.rows.length);
}

/**
 * @param cats  { key: 'Ангиллын нэр' } — дараалал нь хуудасны дараалал
 * @param rows  каталогийн харагдах мөрүүд { id, c, n, d, t, p, v? }
 * @param opts  { variants?: SKINAID_RENDER.variants (UB Beauty-ийн хувилбар `v`-г цэвэрлэгч),
 *                hub?: boolean — ангилал бүрээс /emchilgee#<key> рүү «тайлбар» холбоос }
 * @returns {string} «Ангилал» гарчгийн жагсаалт + ангилал бүрийн <section> (хүснэгт). Мөргүй бол хоосон мөр.
 */
export function priceListHTML(cats, rows, opts = {}) {
  const shown = catalogGroups(cats, rows);
  if (!shown.length) return '';

  const section = (g) => {
    const body = g.rows.flatMap((t) => {
      const vars = opts.variants ? opts.variants(t.v) : [];
      return [
        '      ' + rowHTML(text(t.n), text(t.t), text(t.p), unitNote(t.d)),
        ...vars.map((x) => '      ' + rowHTML(text(t.n) + ' — ' + text(x.n), text(x.t), text(x.p), unitNote(x.d))),
      ];
    });
    return [
      `<section id="${esc(g.key)}" aria-labelledby="h-${esc(g.key)}">`,
      `  <h2 id="h-${esc(g.key)}">${esc(g.label)}</h2>`,
      '  <table class="facts facts--price">',
      `    <caption class="sr-only">${esc(g.label)} — үйлчилгээ, үнэ</caption>`,
      '    <thead><tr><th scope="col">Үйлчилгээ</th><th scope="col">Үнэ</th></tr></thead>',
      '    <tbody>',
      ...body,
      '    </tbody>',
      '  </table>',
      ...(opts.hub && g.known ? [`  <p><a href="/emchilgee#${esc(g.key)}">Эдгээр үйлчилгээний тайлбар →</a></p>`] : []),
      '</section>',
    ].join('\n');
  };

  return [
    '<nav class="toc" aria-labelledby="toc-h">',
    '  <h2 id="toc-h">Ангилал</h2>',
    '  <ol>',
    ...shown.map((g) => `    <li><a href="#${esc(g.key)}">${esc(g.label)}</a></li>`),
    '  </ol>',
    '</nav>',
    ...shown.map(section),
  ].join('\n');
}
