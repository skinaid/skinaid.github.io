/**
 * «Онлайн үзлэг» — хоёр түлхүүр (CONSULT_TOKEN_KEY-ээс тус тусын зориулалтаар гаргана — crypto.js deriveKey; цэвэр функц):
 *   · үйлчлүүлэгчийн түлхүүр — НЭГ захиалгад: зөвхөн захиалгаа бүртгүүлсэн хөтөч авна, төлөв харах, и-мэйлээ засахад. Дугаар
 *     (захиалгын id) мэдсэн хүн түүнийг гаргаж чадахгүй. `ver` нь баримт дахь хувилбартай таарах ёстой (хожим хүчингүй болгох зам).
 *   · туршилтын холбоосын түлхүүр — «Туршилт» горимд шинэ маягтыг харуулах эрх. Захиалга, хувийн мэдээлэлд хандах эрх БИШ.
 */
import { deriveKey, sign, signedOk } from './crypto.js';

const TOKEN = /^([1-9]\d{0,3})\.([A-Za-z0-9_-]{43})$/;
const data = (id, ver) => `consult-customer.v1.${id}.${ver}`;

export function customerToken(master, id, ver) {
  return `${ver}.${sign(deriveKey(master, 'consult-customer'), data(id, ver))}`;
}

/** Гарын үсэг зөв бол түлхүүрийн хувилбар, үгүй бол 0 (сан руу хандахаас ӨМНӨ шалгана) */
export function readCustomerToken(master, id, token) {
  const m = typeof token === 'string' ? TOKEN.exec(token) : null;
  if (!m || !signedOk(deriveKey(master, 'consult-customer'), data(id, Number(m[1])), m[2])) return 0;
  return Number(m[1]);
}

const TEST_DATA = 'consult-test-link.v1';
export const testKey = (master) => sign(deriveKey(master, 'consult-test-link'), TEST_DATA);
export const testKeyOk = (master, key) => signedOk(deriveKey(master, 'consult-test-link'), TEST_DATA, key);
