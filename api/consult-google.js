/**
 * «Онлайн үзлэг» — Google-ийн зөвшөөрлийн урсгалын буцах хаяг: GET https://www.skinaid.mn/api/consult-google.
 * Google Cloud-ийн OAuth client-д ЯГ энэ хаягийг бүртгэнэ (README «Онлайн үзлэг»). Логик: api/_lib/consult/google-callback.js
 * (шалгаад admin руу чиглүүлнэ; хуудас харуулахгүй). Messenger-ийн runtime, Anthropic, UB Beauty-г ачаалахгүй.
 */
import { createConsultGoogleCallback } from './_lib/consult/google-callback.js';
import { createConsultRuntime } from './_lib/consult/wiring.js';

const handler = createConsultGoogleCallback({ google: createConsultRuntime().google });

export function GET(request) {
  return handler(request);
}

export function POST() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'GET', 'Cache-Control': 'no-store' } });
}
