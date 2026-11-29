// JSON-LD (schema.org) үүсгэгч. Зөвхөн content/site.mjs ба catalog-ийн баталгаатай
// утгыг ашиглана; null/хоосон талбарыг орхино. AggregateRating/Review хэзээ ч нэмэхгүй
// (Google өөрийнхөө тухай үнэлгээг LocalBusiness-д харуулдаггүй, зохиомол болох эрсдэлтэй).

const abs = (site, p) => (p.startsWith('http') ? p : site.origin + p);
const compact = (o) => {
  if (Array.isArray(o)) return o.map(compact).filter((v) => v !== undefined);
  if (o && typeof o === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      const c = compact(v);
      if (c === undefined || c === null || c === '' || (Array.isArray(c) && !c.length)) continue;
      out[k] = c;
    }
    return out;
  }
  return o;
};

import { offer, offerGroups, nameAndPrice, parsePrice, priceRange } from '../../deployment/offers.mjs';
export { parsePrice, priceRange };

/** @param asset (path) => хувилбартай зам ('/assets/img/logo.png' → '/assets/img/logo.png?v=…'); build.mjs өгнө */
export function clinicNode(site, catalog, asset = (p) => p) {
  const id = site.origin + '/#clinic';
  const byCat = offerGroups(catalog.cats, catalog.treatments);
  return compact({
    '@type': 'MedicalClinic',
    '@id': id,
    name: site.name,
    alternateName: site.alternateName,
    legalName: site.legalName,
    description: site.description,
    url: site.origin + '/',
    logo: abs(site, asset(site.logo)),
    image: site.images.map((i) => abs(site, asset(i))),
    telephone: site.telephone,
    email: site.email,
    foundingDate: site.foundingDate,
    medicalSpecialty: 'https://schema.org/Dermatology',
    isAcceptingNewPatients: true,
    address: { '@type': 'PostalAddress', ...site.address },
    geo: site.geo ? { '@type': 'GeoCoordinates', latitude: site.geo.latitude, longitude: site.geo.longitude } : null,
    hasMap: site.hasMap,
    openingHoursSpecification: site.openingHours
      ? site.openingHours.map((h) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: h.days, opens: h.opens, closes: h.closes }))
      : null,
    priceRange: priceRange(catalog),
    currenciesAccepted: site.currenciesAccepted,
    paymentAccepted: site.paymentAccepted,
    areaServed: { '@type': 'City', name: site.areaServed },
    hasOfferCatalog: { '@type': 'OfferCatalog', name: 'Эмчилгээ, үйлчилгээ', itemListElement: byCat },
    sameAs: site.sameAs,
  });
}

export function websiteNode(site) {
  return compact({
    '@type': 'WebSite',
    '@id': site.origin + '/#website',
    url: site.origin + '/',
    name: site.name,
    alternateName: site.alternateName.slice(0, 2),
    inLanguage: 'mn',
    publisher: { '@id': site.origin + '/#clinic' },
  });
}

export function webPageNode(site, page) {
  const url = site.origin + page.path;
  return compact({
    '@type': 'WebPage',
    '@id': url + '#webpage',
    url,
    name: page.title,
    description: page.description,
    isPartOf: { '@id': site.origin + '/#website' },
    about: { '@id': site.origin + '/#clinic' },
    inLanguage: 'mn',
  });
}

/** Нүүр хуудасны @graph */
export function homeGraph(site, catalog, page, asset) {
  return { '@context': 'https://schema.org', '@graph': [websiteNode(site), clinicNode(site, catalog, asset), webPageNode(site, page)] };
}

/* ---------- Дэд хуудас (эмчилгээ, hub) ---------- */

/** Дэд хуудсанд эмнэлгийн товч зангилаа (нүүрнийхтэй ижил @id) */
export function clinicRefNode(site, asset = (p) => p) {
  return compact({
    '@type': 'MedicalClinic',
    '@id': site.origin + '/#clinic',
    name: site.name,
    url: site.origin + '/',
    logo: abs(site, asset(site.logo)),
    telephone: site.telephone,
    address: { '@type': 'PostalAddress', ...site.address },
  });
}

export function breadcrumbNode(site, url, items) {
  return {
    '@type': 'BreadcrumbList',
    '@id': url + '#breadcrumb',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: site.origin + it.path })),
  };
}

/** Хянагч эмч (зөвхөн зөвшөөрсөн талбарууд) */
export function personNode(site, key, doc) {
  return compact({
    '@type': 'Person',
    '@id': site.origin + '/#doctor-' + key,
    name: doc.name,
    jobTitle: doc.jobTitle,
    worksFor: { '@id': site.origin + '/#clinic' },
    knowsAbout: doc.knowsAbout,
  });
}

const PROCEDURE_TYPES = {
  procedure: ['MedicalProcedure', 'Service'],
  therapy: ['MedicalTherapy', 'Service'],
  diagnostic: ['DiagnosticProcedure', 'Service'],
  cosmetic: 'Service',
};

/**
 * Эмчилгээний хуудасны @graph.
 * @param ctx { url, title, description, crumbs:[{name,path}], items: catalog мөрүүд, reviewer: {key, doc}|null,
 *              lastReviewed, asset, summaryText }
 */
export function treatmentGraph(site, page, ctx) {
  const url = ctx.url;
  const procId = url + '#procedure';
  const s = page.schema || {};
  const types = PROCEDURE_TYPES[s.kind] || PROCEDURE_TYPES.procedure;
  const offers = ctx.items.filter((t) => parsePrice(t.p)).map((t) => ({ ...offer(t), url }));
  const conditions = (s.conditions || []).map((c, i) => compact({
    '@type': 'MedicalCondition',
    '@id': url + '#condition-' + (i + 1),
    name: c.name,
    alternateName: c.alternateName,
    code: c.icd10 ? { '@type': 'MedicalCode', code: c.icd10, codingSystem: 'ICD-10' } : null,
    // possibleTreatment-ийн муж нь MedicalTherapy — зөвхөн therapy төрөлд холбоно (бусад нь WebPage.about-аар)
    possibleTreatment: s.kind === 'therapy' ? { '@id': procId } : null,
  }));
  // bodyLocation, procedureType нь MedicalProcedure (ба дэд төрөл)-д л хүчинтэй
  const isProc = Array.isArray(types) && types.some((t) => /Procedure$|^MedicalTherapy$/.test(t));
  const procedure = compact({
    '@type': types,
    '@id': procId,
    name: page.h1 || page.name,
    description: ctx.summaryText,
    procedureType: isProc && s.procedureType ? 'https://schema.org/' + s.procedureType : null,
    bodyLocation: isProc ? s.bodyLocation : null,
    provider: { '@id': site.origin + '/#clinic' },
    areaServed: { '@type': 'City', name: site.areaServed },
    offers,
  });
  const person = ctx.reviewer ? personNode(site, ctx.reviewer.key, ctx.reviewer.doc) : null;
  const webpage = compact({
    '@type': 'MedicalWebPage',
    '@id': url + '#webpage',
    url,
    name: ctx.title,
    description: ctx.description,
    inLanguage: 'mn',
    isPartOf: { '@id': site.origin + '/#website' },
    publisher: { '@id': site.origin + '/#clinic' },
    about: [{ '@id': procId }, ...conditions.map((c) => ({ '@id': c['@id'] }))],
    mainEntity: { '@id': procId },
    breadcrumb: { '@id': url + '#breadcrumb' },
    specialty: 'https://schema.org/Dermatology',
    medicalAudience: 'https://schema.org/Patient',
    lastReviewed: person ? ctx.lastReviewed : null,
    reviewedBy: person ? { '@id': person['@id'] } : null,
  });
  return {
    '@context': 'https://schema.org',
    '@graph': [
      compact({ '@type': 'WebSite', '@id': site.origin + '/#website', url: site.origin + '/', name: site.name }),
      clinicRefNode(site, ctx.asset),
      webpage, procedure, ...conditions, ...(person ? [person] : []),
      breadcrumbNode(site, url, ctx.crumbs),
    ],
  };
}

/** /emchilgee hub: CollectionPage + ItemList (нийтлэгдсэн хуудсууд) + BreadcrumbList */
export function hubGraph(site, ctx) {
  const url = ctx.url;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      compact({ '@type': 'WebSite', '@id': site.origin + '/#website', url: site.origin + '/', name: site.name }),
      clinicRefNode(site, ctx.asset),
      compact({
        '@type': 'CollectionPage',
        '@id': url + '#webpage',
        url,
        name: ctx.title,
        description: ctx.description,
        inLanguage: 'mn',
        isPartOf: { '@id': site.origin + '/#website' },
        publisher: { '@id': site.origin + '/#clinic' },
        breadcrumb: { '@id': url + '#breadcrumb' },
        mainEntity: ctx.items.length ? { '@id': url + '#list' } : null,
      }),
      ...(ctx.items.length ? [{
        '@type': 'ItemList',
        '@id': url + '#list',
        itemListElement: ctx.items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, url: site.origin + it.path })),
      }] : []),
      breadcrumbNode(site, url, ctx.crumbs),
    ],
  };
}

/* ---------- Байнгын хуудсууд: /holboo-barih, /une (эмчийн хяналт шаардахгүй) ---------- */

const siteRef = (site) => compact({ '@type': 'WebSite', '@id': site.origin + '/#website', url: site.origin + '/', name: site.name });

/** Дэд хуудасны WebPage зангилаа: эмнэлгийг нүүрний /#clinic @id-аар заана (бүтэн зангилааг давхардуулахгүй) */
function subPageNode(site, type, ctx, extra = {}) {
  const clinic = { '@id': site.origin + '/#clinic' };
  return compact({
    '@type': type,
    '@id': ctx.url + '#webpage',
    url: ctx.url,
    name: ctx.title,
    description: ctx.description,
    inLanguage: 'mn',
    isPartOf: { '@id': site.origin + '/#website' },
    publisher: clinic,
    about: clinic,
    breadcrumb: { '@id': ctx.url + '#breadcrumb' },
    ...extra,
  });
}

/** /holboo-barih: ContactPage + BreadcrumbList. @param ctx { url, title, description, crumbs, asset } */
export function contactGraph(site, ctx) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      siteRef(site),
      clinicRefNode(site, ctx.asset),
      subPageNode(site, 'ContactPage', ctx, { mainEntity: { '@id': site.origin + '/#clinic' } }),
      breadcrumbNode(site, ctx.url, ctx.crumbs),
    ],
  };
}

/**
 * /une: WebPage + OfferCatalog (нүүрний hasOfferCatalog-той ижил offer() хэлбэр; хуудсанд тайлбар харагддаггүй тул
 * зөвхөн нэр, үнэ) + BreadcrumbList. Deploy-ийн bake (deployment/build.mjs) OfferCatalog-ийг Firestore-оор шинэчилнэ.
 * @param ctx { url, title, description, crumbs, asset, name: каталогийн нэр }
 */
export function pricesGraph(site, catalog, ctx) {
  const groups = offerGroups(catalog.cats, catalog.treatments, nameAndPrice);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      siteRef(site),
      clinicRefNode(site, ctx.asset),
      subPageNode(site, 'WebPage', ctx, groups.length ? { mainEntity: { '@id': ctx.url + '#catalog' } } : {}),
      ...(groups.length ? [{ '@type': 'OfferCatalog', '@id': ctx.url + '#catalog', name: ctx.name, itemListElement: groups }] : []),
      breadcrumbNode(site, ctx.url, ctx.crumbs),
    ],
  };
}
