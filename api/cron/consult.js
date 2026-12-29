/**
 * «Онлайн үзлэг»-ийн автомат шалгагч — vercel.json `crons`, 5 минут тутам. Логик: api/_lib/consult/sweep.js.
 * CRON_SECRET-гүй хүсэлт = 401. Messenger-ийн runtime, Anthropic-ийг ачаалахгүй.
 */
import { createConsultCron } from '../_lib/consult/sweep.js';
import { createConsultRuntime } from '../_lib/consult/wiring.js';

const rt = createConsultRuntime();
const handler = createConsultCron({ store: rt.store, runner: rt.runner, google: rt.google, ub: rt.ub, secret: rt.cronSecret, ready: rt.sweepReady, jobs: rt.jobs });

export function GET(request) {
  return handler(request);
}
