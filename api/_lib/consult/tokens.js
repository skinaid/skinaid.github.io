/**
 * «Онлайн үзлэг» — дөрвөн түлхүүр (CONSULT_TOKEN_KEY-ээс тус тусын зориулалтаар гаргана — crypto.js deriveKey; цэвэр функц):
 *   · үйлчлүүлэгчийн түлхүүр — НЭГ захиалгад: зөвхөн захиалгаа бүртгүүлсэн хөтөч авна, төлөв харах, и-мэйлээ засахад. Дугаар
 *     (захиалгын id) мэдсэн хүн түүнийг гаргаж чадахгүй. `ver` нь баримт дахь хувилбартай таарах ёстой (хожим хүчингүй болгох зам).
 *   · асуумжийн түлхүүр — нэг үзлэгийн асуумж БӨГЛӨХ, зураг НЭМЭХ эрх. Захидлаар явдаг тул хариулт, зургийг БУЦААЖ харуулах эрх биш,
 *     и-мэйл засах түлхүүрээс тусдаа. И-мэйл зассанаар хувилбар нь нэмэгдэж, буруу хаягт очсон холбоос хүчингүй болно.
 *   · ноорогийн түлхүүр — үйлчлүүлэгчийн төхөөрөмж дээр бичиж дуусаагүй хариултыг нь шифрлэхэд (assets/js/consult-draft.js). Ямар ч эрх
 *     биш; холбоосын хувилбараас хамаарахгүй тул и-мэйлээ засаад шинэ холбоосоор ороход бичсэн зүйл нь алдагдахгүй.
 *   · туршилтын холбоосын түлхүүр — «Туршилт» горимд шинэ маягтыг харуулах эрх. Захиалга, хувийн мэдээлэлд хандах эрх БИШ.
 */
import { deriveKey, sign, signedOk } from './crypto.js';

const TOKEN = /^([1-9]\d{0,3})\.([A-Za-z0-9_-]{43})$/;
/** Түлхүүрийн хувилбарын дээд утга (TOKEN-ийн 4 орон) */
export const MAX_VERSION = 9999;

const make = (purpose) => (master, id, ver) => `${ver}.${sign(deriveKey(master, purpose), `${purpose}.v1.${id}.${ver}`)}`;
/** Гарын үсэг зөв бол түлхүүрийн хувилбар, үгүй бол 0 (сан руу хандахаас ӨМНӨ шалгана) */
const read = (purpose) => (master, id, token) => {
  const m = typeof token === 'string' ? TOKEN.exec(token) : null;
  return m && signedOk(deriveKey(master, purpose), `${purpose}.v1.${id}.${Number(m[1])}`, m[2]) ? Number(m[1]) : 0;
};

export const customerToken = make('consult-customer');
export const readCustomerToken = read('consult-customer');
export const formToken = make('consult-form');
export const readFormToken = read('consult-form');
export const draftKey = (master, id) => sign(deriveKey(master, 'consult-draft'), `consult-draft.v1.${id}`);

/** Эмч, админы хуудас: нэвтрэлт шаардана, холбоос нь өөрөө эрх биш */
export const DOCTOR_PAGE = 'https://www.skinaid.mn/admin/online';
/** Асуумжийн хуудас. Түлхүүр `#`-ийн дараа: сервер, лог, өөр сайт руу явдаггүй; хуудас уншаад хаягийн мөрнөөс арилгана */
export const FORM_PAGE = 'https://www.skinaid.mn/online-uzleg/asuumj';
export const formUrl = (master, id, ver) => `${FORM_PAGE}#${id}.${formToken(master, id, ver)}`;

const TEST_DATA = 'consult-test-link.v1';
export const testKey = (master) => sign(deriveKey(master, 'consult-test-link'), TEST_DATA);
export const testKeyOk = (master, key) => signedOk(deriveKey(master, 'consult-test-link'), TEST_DATA, key);
