/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг: админы серверийн дуудлага, дэлгэцийн мэдэгдэл (m-consult.js, m-consult-visits.js, m-consult-settings.js,
   m-consult-preview.js). Сервер: POST /api/consult-admin (api/_lib/consult/admin-api.js, visits-admin.js) — Firebase ID token-оор.
   ========================================================================== */
import { session } from './core.js?v=2c361933';
import { snack } from './ui.js?v=c5fa361e';
import { caller } from './consult-tools.js?v=fee8ad50';

export const api = caller('/api/consult-admin', () => session.user);

/** Дэлгэцийн мэдэгдэл: шинэ нь өмнөхөө хаана. Алдааны мэдэгдэл өөрөө хаагддаггүй тул эс бөгөөс «уншиж чадсангүй», «шалгалаа» хоёр зэрэг
 *  харагдана (үр дүн нь товчныхоо дэргэд бичээстэй хэвээр) */
let last = null;
export function say(text, o) { last?.dismiss(); last = snack(text, o); }
