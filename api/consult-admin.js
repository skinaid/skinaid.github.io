/**
 * Admin «Онлайн үзлэг» — POST https://www.skinaid.mn/api/consult-admin. Firebase ID token (Google, allowlist =
 * firestore.rules) шаардана. Логик: api/_lib/consult/admin-api.js (Google-ийн холболт, туршилт), visits-admin.js (захиалгууд,
 * тохиргоо). UB Beauty-ээс зөвхөн уншина. Messenger-ийн runtime, Anthropic-ийг ачаалахгүй.
 */
import { consultStatus } from './_lib/config.js';
import { createConsultAdminHandler } from './_lib/consult/admin-api.js';
import { createVisitsAdmin } from './_lib/consult/visits-admin.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const rt = createConsultRuntime();
const visits = createVisitsAdmin({
  store: rt.store, runner: rt.runner, unlinked: rt.unlinked, pilot: rt.pilot, ub: rt.ub, google: rt.google, tokenKey: rt.tokenKey, cronReady: () => Boolean(rt.cronSecret), formsReady: rt.formsReady,
});
const handler = createConsultAdminHandler({
  google: rt.google, calendar: rt.calendar, meet: rt.meet, mailer: rt.mailer, fs: rt.fs, visits, status: () => consultStatus(), formsReady: rt.formsReady,
  settings: () => rt.store.settings(true), sweepInfo: () => rt.store.sweepInfo(), doctorMailed: (id, email) => rt.store.doctorMailed(id, email),
});

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
