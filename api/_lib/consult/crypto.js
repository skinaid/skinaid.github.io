/**
 * «Онлайн үзлэг» — нууцлалын туслахууд (node:crypto, гадны сангүй; I/O-гүй).
 *
 * Ганц эх түлхүүр (`CONSULT_TOKEN_KEY`, Vercel env — config.js consultConfig) → зориулалт бүрт HKDF-ээр ТУСДАА түлхүүр:
 * нэг зориулалтын түлхүүр алдагдсан ч нөгөөг нь гаргаж болохгүй, нэг зориулалтын гарын үсгийг нөгөөд ашиглаж болохгүй.
 *   · `seal` / `open`  — AES-256-GCM: Google-ийн refresh token-ийг Firestore-д ШИФРЛЭЖ хадгална (сангаас уншсан хүн
 *                        Vercel-ийн түлхүүргүйгээр ашиглаж чадахгүй). `aad` = баримтын зам — шифрийг өөр баримт руу зөөж
 *                        болохгүй.
 *   · `sign` / `signedOk` — HMAC-SHA256: OAuth-ийн `state` (google-oauth.js).
 * Түлхүүр, token, задалсан утгыг ХЭЗЭЭ Ч логлохгүй, алдааны мессежид оруулахгүй (алдаа = тогтмол код).
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

/** HKDF-ийн тогтмол salt (нууц биш — зориулалтыг энэ системд уяна) */
const SALT = 'skinaid-consult-v1';
const SEAL_VERSION = 'v1';

export class ConsultCryptoError extends Error {
  /** @param {string} code тогтмол код */
  constructor(code) {
    super(code);
    this.name = 'ConsultCryptoError';
    this.code = code;
  }
}

/**
 * Эх түлхүүрээс зориулалтын 32 байт түлхүүр.
 * @param {string} master ≥ 32 тэмдэгт (consultConfig шалгасан)
 * @param {string} purpose жишээ: 'oauth-refresh', 'oauth-state'
 */
export function deriveKey(master, purpose) {
  if (typeof master !== 'string' || master.length < 32) throw new ConsultCryptoError('no_key');
  if (typeof purpose !== 'string' || !purpose) throw new ConsultCryptoError('no_purpose');
  return Buffer.from(hkdfSync('sha256', Buffer.from(master, 'utf8'), Buffer.from(SALT, 'utf8'), Buffer.from(purpose, 'utf8'), 32));
}

/**
 * @param {Buffer} key 32 байт
 * @param {string} plaintext
 * @param {string} aad шифрийг уях тогтмол (баримтын зам)
 * @returns {string} `v1.<iv>.<шифр>.<tag>` (base64url)
 */
export function seal(key, plaintext, aad, { iv = randomBytes(12) } = {}) {
  if (typeof plaintext !== 'string' || !plaintext) throw new ConsultCryptoError('empty');
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(String(aad), 'utf8'));
  const ct = Buffer.concat([c.update(plaintext, 'utf8'), c.final()]);
  return [SEAL_VERSION, iv.toString('base64url'), ct.toString('base64url'), c.getAuthTag().toString('base64url')].join('.');
}

/**
 * @param {Buffer} key
 * @param {unknown} sealed
 * @param {string} aad
 * @returns {string} задалсан утга; хэлбэр буруу / түлхүүр, aad таарахгүй / өөрчлөгдсөн бол ConsultCryptoError('bad_seal')
 */
export function open(key, sealed, aad) {
  const parts = typeof sealed === 'string' ? sealed.split('.') : [];
  if (parts.length !== 4 || parts[0] !== SEAL_VERSION || !parts.slice(1).every((p) => /^[A-Za-z0-9_-]+$/.test(p))) throw new ConsultCryptoError('bad_seal');
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[3], 'base64url');
  if (iv.length !== 12 || tag.length !== 16) throw new ConsultCryptoError('bad_seal');
  try {
    const d = createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(Buffer.from(String(aad), 'utf8'));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(Buffer.from(parts[2], 'base64url')), d.final()]).toString('utf8');
  } catch {
    throw new ConsultCryptoError('bad_seal');
  }
}

/** HMAC-SHA256 → base64url */
export function sign(key, data) {
  return createHmac('sha256', key).update(String(data), 'utf8').digest('base64url');
}

/** Гарын үсгийг тогтмол хугацаанд тулгана */
export function signedOk(key, data, signature) {
  if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(signature)) return false;
  const want = Buffer.from(sign(key, data), 'utf8');
  const got = Buffer.from(signature, 'utf8');
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Мөрүүдийг тогтмол хугацаанд тулгана (урт нь зөрвөл false) */
export function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = createHash('sha256').update(a, 'utf8').digest();
  const y = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(x, y);
}

export const sha256hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const randomHex = (bytes = 16) => randomBytes(bytes).toString('hex');
export const uuid = () => randomUUID();
