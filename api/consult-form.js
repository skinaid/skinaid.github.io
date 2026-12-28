/**
 * «Онлайн үзлэг»-ийн асуумж, зураг хүлээн авах — POST https://www.skinaid.mn/api/consult-form (нэвтрэлтгүй, хувийн холбоосын
 * түлхүүрээр). Логик, хамгаалалт: api/_lib/consult/form-api.js. UB Beauty, Google руу хандахгүй.
 */
import { createFormHandler } from './_lib/consult/form-api.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const rt = createConsultRuntime();
const handler = createFormHandler({ store: rt.store, photos: rt.photos, tokenKey: rt.tokenKey, ready: rt.formsReady });

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
