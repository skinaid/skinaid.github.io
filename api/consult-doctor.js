/**
 * «Онлайн үзлэг»-ийн хариулт, зургийг эмч, админд харуулах — POST https://www.skinaid.mn/api/consult-doctor. Firebase ID token (Google)
 * шаардана: эмч зөвхөн өөрийн үзлэгийг харна. Логик, хамгаалалт: api/_lib/consult/doctor-api.js.
 */
import { createDoctorHandler } from './_lib/consult/doctor-api.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const rt = createConsultRuntime();
const handler = createDoctorHandler({ store: rt.store, runner: rt.runner, photos: rt.photos, ready: rt.formsReady });

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
