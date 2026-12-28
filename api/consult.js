/**
 * Сайтын «Онлайн үзлэг» захиалга — POST https://www.skinaid.mn/api/consult (нэвтрэлтгүй). Логик, хамгаалалт:
 * api/_lib/consult/public-api.js. Захиалга үүсгэхгүй, төлбөр авахгүй: UB Beauty-д үүссэн захиалгыг уншиж баталгаажуулаад урилга
 * илгээнэ. Messenger-ийн runtime, Anthropic-ийг ачаалахгүй.
 */
import { createConsultPublicHandler } from './_lib/consult/public-api.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const rt = createConsultRuntime();
const handler = createConsultPublicHandler({ store: rt.store, runner: rt.runner, tokenKey: rt.tokenKey, ready: rt.ready, formsReady: rt.formsReady });

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
