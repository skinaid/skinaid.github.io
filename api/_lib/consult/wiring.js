/**
 * «Онлайн үзлэг» — жинхэнэ хамаарлуудын холболт. Зургаан entry хуваалцана: api/consult.js (сайт), api/consult-form.js (асуумж),
 * api/consult-doctor.js (эмч), api/consult-admin.js, api/consult-google.js, api/cron/consult.js.
 * Firestore = серверийн IAM-аар (gcp-auth.js → firestore.js; firestore.rules, App Check-д хамаарахгүй); Google = илгээх хаягийн
 * хадгалсан зөвшөөрлөөр (google-oauth.js); UB Beauty = ЗӨВХӨН унших (ub-consult.js). Messenger-ийн runtime, Anthropic-ийг АЧААЛАХГҮЙ.
 */
import { consultConfig, consultStatus, cronSecret } from '../config.js';
import { createFirestore } from '../firestore.js';
import { createGcpAuth } from '../gcp-auth.js';
import { createStaffAlerts } from './alerts.js';
import { createCalendar } from './calendar.js';
import { createGoogleConnection } from './google-oauth.js';
import { createMailer } from './mailer.js';
import { createMeet } from './meet.js';
import { createPhotoStore } from './photo-store.js';
import { createRunner } from './runner.js';
import { createConsultStore } from './store.js';
import { CONSULT_SENDER_NAME } from './texts.js';
import { formUrl } from './tokens.js';
import { createUbConsult } from './ub-consult.js';
import { createUnlinked } from './unlinked.js';

export function createConsultRuntime(env = process.env) {
  const auth = createGcpAuth({ env });
  const fs = createFirestore({ projectId: auth.projectId, getAccessToken: auth.getAccessToken });
  const config = consultConfig(env);
  const google = createGoogleConnection({ fs, config });
  const calendar = createCalendar({ getAccessToken: google.getAccessToken });
  const mailer = createMailer({ getAccessToken: google.getAccessToken, fromName: CONSULT_SENDER_NAME, fromEmail: google.sender });
  const meet = createMeet({ getAccessToken: google.getAccessToken });
  const ub = createUbConsult({ env });
  const store = createConsultStore({ fs });
  const photos = createPhotoStore({ env });
  const runner = createRunner({ store, ub, calendar, meet, mailer, photos, formUrl: config.tokenKey ? (c) => formUrl(config.tokenKey, c.id, c.form.ver) : null });
  const unlinked = createUnlinked({ store, ub });
  /** «Туршилт»-ын үед: хуучин журмаар захиалсан, гараар бүртгэж урилга явуулж болох үзлэгүүд */
  const pilot = createUnlinked({ store, ub, pilot: true });
  /** Асуумж, эмчийн хуудас: түлхүүр, сан, зургийн сан гурвуулаа бэлэн */
  const formsReady = () => Boolean(config.tokenKey && consultStatus(env).serverAuth && photos.configured());
  const alerts = createStaffAlerts({ store, unlinked, google, mailer, formsReady });
  return {
    fs, google, calendar, mailer, meet, ub, store, photos, runner, unlinked, pilot, formsReady, tokenKey: config.tokenKey, cronSecret: cronSecret(env),
    /** Шалгагчийн нэмэлт ажлууд (sweep.js), дарааллаараа: ажилтны мэдэгдэл «Туршилт»-ын жагсаалтаас түрүүлнэ */
    jobs: { unlinked: unlinked.run, alerts: alerts.run, pilot: pilot.run },
    /** Захиалга бүртгэх, төлбөр шалгах боломжтой юу (Google холбогдсон эсэх ХАМААРАХГҮЙ — урилга дараалалд хүлээнэ) */
    ready: () => Boolean(config.tokenKey && consultStatus(env).serverAuth && ub.configured()),
    /** Автомат шалгагчид сан л хэрэгтэй: UB Beauty-ийн түлхүүр алга болсон ч үзлэг бүрт тэмдэглэгдэж, хадгалах хугацаа дууссан нь устна */
    sweepReady: () => Boolean(consultStatus(env).serverAuth),
  };
}
