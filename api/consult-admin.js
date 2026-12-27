/**
 * Admin «Онлайн үзлэг» — POST https://www.skinaid.mn/api/consult-admin. Firebase ID token (Google, allowlist =
 * firestore.rules) шаардана. Логик: api/_lib/consult/admin-api.js. 1-р шат: Google-ийн холболт ба туршилтын урилга / захидал —
 * үйлчлүүлэгчийн захиалга, төлбөрт хүрэхгүй. Messenger-ийн runtime, Anthropic, UB Beauty-г ачаалахгүй.
 */
import { consultStatus } from './_lib/config.js';
import { createConsultAdminHandler } from './_lib/consult/admin-api.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const rt = createConsultRuntime();
const handler = createConsultAdminHandler({ google: rt.google, calendar: rt.calendar, mailer: rt.mailer, fs: rt.fs, status: () => consultStatus() });

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
