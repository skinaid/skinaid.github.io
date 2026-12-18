/**
 * Admin «Нүүр хуудас» → «Видео бичлэг»: бичлэг шууд оруулах — POST https://www.skinaid.mn/api/admin-video. Логик:
 * api/_lib/admin-video-api.js. Файл энэ функцээр ДАМЖИХГҮЙ (presigned холбоосоор хөтчөөс Vercel Blob руу шууд);
 * Messenger-ийн runtime, Anthropic-ийг ачаалахгүй. Firestore: нийтэлсэн агуулгыг УНШИНА (устгахын өмнө холбоос шалгах);
 * БИЧИХ нь зөвхөн олгосон зөвшөөрлийн бүртгэл (`video_permits/open` — admin-video-api.js PERMITS_DOC, `start` дээр).
 */
import { createAdminVideoHandler } from './_lib/admin-video-api.js';
import { createVideoStore } from './_lib/video-store.js';
import { createGcpAuth } from './_lib/gcp-auth.js';
import { createFirestore } from './_lib/firestore.js';

const auth = createGcpAuth();
const db = createFirestore({ projectId: auth.projectId, getAccessToken: auth.getAccessToken });
const handler = createAdminVideoHandler({ store: createVideoStore(), fs: db });

export function POST(request) {
  return handler(request);
}

export function GET() {
  return new Response(JSON.stringify({ ok: false, error: 'method' }), { status: 405, headers: { 'Content-Type': 'application/json', Allow: 'POST', 'Cache-Control': 'no-store' } });
}
