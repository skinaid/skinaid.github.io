/**
 * Messenger AI — орчны хувьсагч (Vercel env). Нууцын УТГЫГ лог, Firestore, хариу, URL-д ХЭЗЭЭ Ч гаргахгүй:
 * гадагш зөвхөн «тохируулсан эсэх» boolean (`configStatus`) явна. Эзэмшигч Vercel → Settings → Environment
 * Variables-д тавина (README «Messenger AI»).
 */
import { metaConfig } from './social/meta-config.js';
import { ubSyncConfig } from './ub-catalog-sync.js';

export const FIREBASE_PROJECT_ID = 'skinaid-mn';

const t = (env, k) => String(env[k] ?? '').trim();

/** Google Cloud-ийн серверийн эрх: WIF (Vercel OIDC) эсвэл service account JSON (нөөц) */
export function gcpConfig(env = process.env) {
  const wif = {
    projectNumber: t(env, 'GCP_PROJECT_NUMBER'),
    poolId: t(env, 'GCP_WORKLOAD_IDENTITY_POOL_ID'),
    providerId: t(env, 'GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID'),
    serviceAccountEmail: t(env, 'GCP_SERVICE_ACCOUNT_EMAIL'),
    audience: t(env, 'GCP_AUDIENCE'),
  };
  const wifOk = /^\d{6,20}$/.test(wif.projectNumber) && /^[a-z0-9-]{4,32}$/.test(wif.poolId)
    && /^[a-z0-9-]{4,32}$/.test(wif.providerId) && /^[^@\s]+@[a-z0-9.-]+\.iam\.gserviceaccount\.com$/.test(wif.serviceAccountEmail);
  const keyJson = t(env, 'FIREBASE_SERVICE_ACCOUNT');
  return {
    projectId: t(env, 'GCP_PROJECT_ID') || FIREBASE_PROJECT_ID,
    mode: wifOk ? 'wif' : keyJson ? 'key' : null,
    wif,
    keyJson,
  };
}

export function anthropicConfigured(env = process.env) {
  return /^sk-ant-/.test(t(env, 'ANTHROPIC_API_KEY'));
}

export function cronSecret(env = process.env) {
  const s = t(env, 'CRON_SECRET');
  return s.length >= 16 ? s : '';
}

/**
 * Vercel Blob — нүүр хуудасны видеоны хадгалалт (video-store.js). SDK-ийн хүлээн авдаг хоёр нэвтрэлтийн аль нэг нь env-д
 * байх ёстой: `BLOB_STORE_ID` (нэвтрэлт = Vercel OIDC, урт хугацааны нууцгүй — анхдагч) эсвэл `BLOB_READ_WRITE_TOKEN`
 * (нөөц зам; хоёулаа байвал token давуу — шалтгааныг video-store.js-ээс үз). Буруу хэлбэртэй утга = тохируулаагүй.
 * Token-ийн утга зөвхөн video-store.js-ээр SDK-д дамжина.
 */
export function blobConfig(env = process.env) {
  const storeId = t(env, 'BLOB_STORE_ID');
  const token = t(env, 'BLOB_READ_WRITE_TOKEN');
  return {
    storeId: /^[A-Za-z0-9_-]{4,100}$/.test(storeId) ? storeId : '',
    token: /^vercel_blob_rw_[A-Za-z0-9]+_\S+$/.test(token) ? token : '',
  };
}

/** Admin «Тохиргоо»-д харагдах тохиргооны төлөв — ЗӨВХӨН boolean, утга биш */
export function configStatus(env = process.env) {
  const m = metaConfig(env);
  const g = gcpConfig(env);
  return {
    metaAppSecret: Boolean(m.appSecret),
    metaVerifyToken: Boolean(m.verifyToken),
    metaAppId: Boolean(m.appId),
    metaPageId: Boolean(m.pageId),
    metaPageToken: Boolean(m.pageToken),
    psidSalt: Boolean(m.psidKey),
    anthropicKey: anthropicConfigured(env),
    cronSecret: Boolean(cronSecret(env)),
    // UB Beauty-ийн нууц түлхүүр (каталогийн синк, чатаар цаг захиалах) — зөв хэлбэртэй эсэх л
    ubKey: Boolean(ubSyncConfig(env).key),
    serverAuth: g.mode ?? 'none',
  };
}
