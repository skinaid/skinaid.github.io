// Эмчилгээний жагсаалтын (/emchilgee, hub) «Ангилал» + ангилал бүрийн хэсэг — НЭГ эх сурвалж. tools/lib/pages.mjs
// (статик; assets/js/catalog-defaults.js) ба deployment/build.mjs (deploy үеийн bake; Firestore settings/catalog)
// хоёулаа үүнийг дуудна. tools/ Vercel-д байршдаггүй тул энд байрлана (price-list.mjs-ийн адил).
//
// Мөрийн HTML-ийг дуудагч өгнө (opts.row = SKINAID_RENDER.row — нүүрний жагсаалттай ижил загвар). Нуусан (hidden)
// мөрийг дуудагч шүүж өгнө. Бүлэглэлт нь price-list.mjs-ийн catalogGroups: /une-тэй яг ижил ангиллууд гарна.

import { catalogGroups } from './price-list.mjs';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const ind = (s, n) => s.split('\n').map((l) => (l ? ' '.repeat(n) + l : l)).join('\n');

export const HUB_LIST_ID = 'hubList';

/**
 * @param cats  { key: 'Ангиллын нэр' } — дараалал нь хуудасны дараалал
 * @param rows  каталогийн харагдах мөрүүд { id, c, n, d, t, p, v? }
 * @param opts  { row: (t) => string — нэг мөрийн HTML,
 *                extras?: { [key]: string } — ангиллын гарчгийн доорх статик хэсэг (чиглүүлэх текст, нийтлэгдсэн
 *                  хуудасны карт) бэлэн HTML-ээр. Зөвхөн мөртэй ангилалд гарна. }
 * @returns {string} «Ангилал» жагсаалт + ангилал бүрийн <section id="<key>">. Мөргүй бол хоосон мөр.
 */
export function hubListHTML(cats, rows, opts = {}) {
  const shown = catalogGroups(cats, rows);
  if (!shown.length) return '';
  const extras = opts.extras || {};

  const section = (g) => {
    const extra = Object.prototype.hasOwnProperty.call(extras, g.key) && typeof extras[g.key] === 'string' ? extras[g.key] : '';
    return [
      `<section id="${esc(g.key)}" aria-labelledby="h-${esc(g.key)}">`,
      `  <h2 id="h-${esc(g.key)}">${esc(g.label)}</h2>`,
      ...(extra ? [ind(extra, 2)] : []),
      '  <div class="list">',
      ...g.rows.map((t) => '    ' + opts.row(t)),
      '  </div>',
      '</section>',
    ].join('\n');
  };

  const toc = [
    '<nav class="toc" aria-labelledby="toc-h">',
    '  <h2 id="toc-h">Ангилал</h2>',
    '  <ol>',
    ...shown.map((g) => `    <li><a href="#${esc(g.key)}">${esc(g.label)}</a></li>`),
    '  </ol>',
    '</nav>',
  ].join('\n');

  return [toc, ...shown.map(section)].join('\n\n');
}
