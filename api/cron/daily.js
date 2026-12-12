/**
 * Өдөр бүрийн cron — vercel.json `crons` (УБ 04:00). Логик: api/_lib/cron.js. CRON_SECRET-гүй хүсэлт = 401.
 */
import { createCronHandler } from '../_lib/cron.js';
import { getRuntime } from '../_lib/runtime.js';
import { createVideoStore } from '../_lib/video-store.js';

// Нүүр хуудасны видеоны хадгалалт (Vercel Blob) — холбоогүй бол cron тэр алхмыг алгасна
const handler = createCronHandler({ getRuntime: () => getRuntime(), videoStore: createVideoStore() });

export function GET(request) {
  return handler(request);
}
