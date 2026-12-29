/**
 * Сайтын «Онлайн үзлэг» захиалга — https://www.skinaid.mn/api/consult (нэвтрэлтгүй; GET = нээлттэй юу, POST = үйлдлүүд). Логик,
 * хамгаалалт: api/_lib/consult/public-api.js. Захиалга үүсгэхгүй, төлбөр авахгүй: UB Beauty-д үүссэн захиалгыг уншиж баталгаажуулаад урилга
 * илгээнэ. Messenger-ийн runtime, Anthropic-ийг ачаалахгүй.
 */
import { createConsultPublicHandler } from './_lib/consult/public-api.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const rt = createConsultRuntime();
const handler = createConsultPublicHandler({ store: rt.store, runner: rt.runner, google: rt.google, tokenKey: rt.tokenKey, ready: rt.ready, formsReady: rt.formsReady });

export function POST(request) {
  return handler(request);
}

export function GET(request) {
  return handler(request);
}
