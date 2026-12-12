/**
 * Admin «Захиалга» — сайтын онлайн (UB Beauty) захиалгын амьд төлөв: POST https://www.skinaid.mn/api/admin-bookings.
 * Firebase ID token (Google, allowlist = firestore.rules) шаардана. Логик: api/_lib/admin-bookings-api.js.
 * UB Beauty-ээс ЗӨВХӨН уншина (api/_lib/ub-booking-reader.js) — юу ч хадгалахгүй, үүсгэхгүй, үйлчлүүлэгч рүү юу ч илгээхгүй.
 */
import { createAdminBookingsHandler } from './_lib/admin-bookings-api.js';
import { createUbBookingReader } from './_lib/ub-booking-reader.js';

const handler = createAdminBookingsHandler({ reader: createUbBookingReader() });

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
