/**
 * «Онлайн үзлэг» — жинхэнэ хамаарлуудын холболт (хоёр entry хуваалцана: api/consult-admin.js, api/consult-google.js).
 * Firestore = серверийн IAM-аар (gcp-auth.js → firestore.js; firestore.rules, App Check-д хамаарахгүй); Google = илгээх хаягийн
 * хадгалсан зөвшөөрлөөр (google-oauth.js). Messenger-ийн runtime, Anthropic, UB Beauty-г АЧААЛАХГҮЙ.
 */
import { consultConfig } from '../config.js';
import { createFirestore } from '../firestore.js';
import { createGcpAuth } from '../gcp-auth.js';
import { createCalendar } from './calendar.js';
import { createGoogleConnection } from './google-oauth.js';
import { createMailer } from './mailer.js';
import { CONSULT_SENDER_NAME } from './texts.js';

export function createConsultRuntime(env = process.env) {
  const auth = createGcpAuth({ env });
  const fs = createFirestore({ projectId: auth.projectId, getAccessToken: auth.getAccessToken });
  const google = createGoogleConnection({ fs, config: consultConfig(env) });
  const calendar = createCalendar({ getAccessToken: google.getAccessToken });
  const mailer = createMailer({ getAccessToken: google.getAccessToken, fromName: CONSULT_SENDER_NAME, fromEmail: google.sender });
  return { fs, google, calendar, mailer };
}
