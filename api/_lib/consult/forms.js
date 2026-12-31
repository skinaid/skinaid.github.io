/**
 * «Онлайн үзлэг» — асуумж, зургийн ДҮРЭМ (цэвэр функцүүд: сан, сүлжээ, цаг байхгүй). Асуулт, хариултын шалгалт өөрөө =
 * assets/js/consult-form-schema.js (хуудастай ижил файл).
 *
 * Хоёр баримт:
 *   · `consults/{id}.form` — товч байдал (илгээсэн эсэх, хэдэн зураг, яаралтай эсэх). Эрүүл мэндийн мэдээлэлгүй: жагсаалт, мэдэгдэл үүнийг
 *     уншина.
 *   · `consult_forms/{id}` — хариулт ба зургийн жагсаалт. Зөвхөн хариуцсан эмч, админд (doctor-api.js) гарна.
 * Зургийн «багц» (`round`): 0 = оруулсан боловч илгээгээгүй, 1 = асуумжтай хамт, 2+ = дараа нэмж илгээсэн.
 *
 * Зургийн ФАЙЛ (`file`) = оролдлого бүрт шинэ нэр, эхэнд нь тухайн үеийн `form.gen`. Цэвэрлэгээ бүр эхлээд `gen`-ийг нэмнэ → хууль ёсны файл
 * = бүртгэгдсэн, эсвэл ОДООГИЙН үеийнх (`keeps`); бусдыг хэдийд ч арилгаж болно. Замдаа байсан зураг хуучин үеийнхээ нэртэй ирээд
 * бүртгэгдэж чадахгүй.
 */
import { PHOTO, PHOTO_KINDS, privateOnly } from '../../../assets/js/consult-form-schema.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Холбоос үзлэг дууссаны дараа хэр удаан нээлттэй байх; эмч зураг дахин авахыг хүссэн бол тэр цагаас */
export const OPEN_AFTER_MS = DAY;
export const OPEN_ASKED_MS = 7 * DAY;
/** Асуумжаа илгээгээгүй хүний зураг үзлэгийн дараа, цуцлагдсан үзлэгийн хариулт, зураг цуцалснаас хойш хэдий хугацаанд үлдэх */
export const KEEP_DRAFT_MS = 3 * DAY;
export const KEEP_CANCELLED_MS = 7 * DAY;
/** «Туршилтын асуумж» бүхэлдээ устах хугацаа */
export const KEEP_SAMPLE_MS = DAY;
/** Эмч: үзлэг эхлэхээс ийм хугацааны өмнөөс «Үзлэг хийсэн» гэж тэмдэглэнэ; дууссанаас хойш ийм хугацаанд зураг дахин хүсэж болно */
export const DONE_EARLY_MS = 30 * MIN;
export const ASK_LATE_MS = 30 * DAY;

export const MAX_ROUNDS = 6;
/** Нэг үзлэгт илгээж болох нийт зураг; нэг холбоосоор (устгасныг оруулаад) хадгалж болох удаа */
export const MAX_PHOTOS = 40;
export const MAX_UPLOADS = 80;
/** Хассан зургийн дугаарыг хэдийг санах вэ: замдаа байсан нь хожуу ирээд буцаж орохгүй */
export const MAX_DROPPED = 100;
export const ASK_NOTE_MAX = 300;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v : []);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);

/** `consults/{id}.form` → бүрэн хэлбэр */
export function readForm(v) {
  const d = obj(v);
  return {
    state: d.state === 'draft' || d.state === 'sent' ? d.state : '',   // '' = эхлээгүй · draft = зураг орсон, илгээгээгүй · sent = илгээсэн
    at: num(d.at),              // асуумжийг илгээсэн
    urgent: d.urgent === true,
    via: num(d.via),            // ямар хувилбарын холбоосоор илгээсэн: `ver`-ээс бага бол и-мэйлийг нь засахаас ӨМНӨХ хаягт очсон холбоосоор
    other: d.other === true,    // үзлэгт цаг захиалсан хүн өөрөө биш,
    child: d.child === true,    //   18 нас хүрээгүй хүн орно
    photos: num(d.photos),      // илгээсэн зургийн тоо
    round: num(d.round),        // сүүлчийн илгээлтийн дугаар
    roundAt: num(d.roundAt),    //   ба цаг
    ask: num(d.ask),            // эмч зураг дахин авахыг хүссэн
    ver: num(d.ver) || 1,       // холбоосын хувилбар (tokens.js formToken)
    used: d.used === true,      // зургийн санд хэзээ нэгэн цагт юм орсон байж болно (буцаж `false` болохгүй)
    tidy: d.tidy === true,      // …түүнээс хойш цэвэрлэгээ хийгдсэн, шинэ зураг ирээгүй
    gen: num(d.gen),            // зургийн файлын үе (цэвэрлэгээ бүрт нэмэгдэнэ)
    wiped: num(d.wiped),        // хариултыг нь устгасан цаг
    quiet: d.quiet === true,    // үйлчлүүлэгч өөрөө устгуулсан (`hushed`)
    off: d.off === true,        // асуумжгүй үзлэг: «Туршилт»-ын үед ажилтан гараар бүртгэсэн (runner.js adopt) — холбоос, сануулга, «бөглөөгүй» гэх тэмдэг байхгүй
  };
}

const PHOTO_ID = /^[0-9a-f]{32}$/;
/** Зургийн дугаарыг хуудас өөрөө үүсгэдэг (санамсаргүй): хариу нь алдагдаж дахин илгээсэн зураг давхар орохгүй */
export const isPhotoId = (v) => typeof v === 'string' && PHOTO_ID.test(v);
const FILE = /^\d{1,9}-[0-9a-f]{32}$/;
export const fileName = (gen, hex) => `${gen}-${hex}`;
/** `consult_forms/{id}` → бүрэн хэлбэр (баримт байхгүй бол хоосон) */
export function readFormDoc(data) {
  const d = obj(data);
  const ask = obj(d.ask);
  return {
    version: str(d.version, 20),     // асуултуудын хувилбар (FORM_VERSION)
    answers: obj(d.answers),
    // Эмчид харуулах мөрүүд: илгээх үед нь асуусан бичвэрээрээ
    rows: list(d.rows).map(obj).map((s) => ({
      title: str(s.title, 100), rows: list(s.rows).map(obj).map((r) => ({ q: str(r.q, 400), a: list(r.a).filter((x) => typeof x === 'string'), mark: r.mark === true })),
    })),
    sentAt: num(d.sentAt),
    photos: list(d.photos).map(obj).filter((p) => isPhotoId(p.id) && FILE.test(p.file) && PHOTO_KINDS.includes(p.kind))
      .map((p) => ({ id: p.id, file: p.file, kind: p.kind, w: num(p.w), h: num(p.h), bytes: num(p.bytes), at: num(p.at), round: num(p.round) })),
    uploads: num(d.uploads),
    dropped: list(d.dropped).filter(isPhotoId).slice(-MAX_DROPPED),
    ask: { at: num(ask.at), note: str(ask.note, ASK_NOTE_MAX) },
  };
}

/** Болсон эсвэл болох үзлэг. Үзлэг ХИЙСНИЙ дараа захиалгыг нь цуцалсан (жишээ нь төлбөрийг нь буцаасан) ч хийсэн үзлэг хэвээр */
export const held = (c) => c.state === 'booked' || (c.state === 'cancelled' && c.doneAt > 0);
/** Эмчийн зураг дахин авах хүсэлт хариулаагүй байгаа юу */
export const asked = (f) => f.state === 'sent' && f.ask > f.roundAt;
/** Хариултаа устгуулсан бөгөөд дахин бөглөж эхлээгүй: бөглөхийг бүү сануул */
export const hushed = (f) => f.quiet && !f.state;

/**
 * Үйлчлүүлэгч асуумж бөглөж, зураг нэмж болох уу. UB Beauty захиалгыг түр олохгүй байх (`missing`) нь хаахгүй. Асуумжгүй үзлэгт (`off`) хэзээ ч үгүй.
 * @returns {boolean}
 */
export const formOpen = (c, nowMs) => !c.form.off && c.state === 'booked' && (nowMs <= c.endMs + OPEN_AFTER_MS || (asked(c.form) && nowMs <= c.form.ask + OPEN_ASKED_MS));

export const sentPhotos = (doc) => doc.photos.filter((p) => p.round > 0);
export const countKinds = (photos) => Object.fromEntries(PHOTO_KINDS.map((k) => [k, photos.filter((p) => p.kind === k).length]));
/**
 * Илгээсэн асуумжид арьсны зураг хамаатай юу. Арьсны зураггүй илгээсэн = асуудал нь нууц эрхтэн орчимд (consult-form-schema.js `noPhoto`,
 * `privateOnly`): дараа нь ч авахгүй, хүсэхгүй (flow.js canAsk).
 */
export const takesSkin = (doc) => countKinds(sentPhotos(doc)).skin > 0 && !privateOnly(doc.answers);
const refuses = (c, doc, kind) => kind === 'skin' && c.form.state === 'sent' && !takesSkin(doc);
/** Хараахан илгээгээгүй зураг. Одоо авдаггүй төрлийнх нь (хариултаа өөрчлөхөөс өмнө оруулсан) хуудсанд ч, эмчид ч гарахгүй: цэвэрлэгээнд устна */
export const drafts = (c, doc) => doc.photos.filter((p) => p.round === 0 && !refuses(c, doc, p.kind));
/** Одоо дахиад хэдэн зураг нэмж болох вэ (төрөл бүрээр). Илгээх эрх дууссан бол бүгд 0 */
export function room(c, doc) {
  const now = countKinds(drafts(c, doc));
  const total = Math.max(0, Math.min(MAX_PHOTOS - doc.photos.length, MAX_UPLOADS - doc.uploads));
  const closed = c.form.round >= MAX_ROUNDS;
  return Object.fromEntries(PHOTO_KINDS.map((k) => [k, closed || refuses(c, doc, k) ? 0 : Math.max(0, Math.min(PHOTO.max[k] - now[k], total))]));
}

/** Устгах зүйл байгаа юу: бүртгэгдэж амжаагүй зураг ч санд үлдсэн байж болно (`used`) */
export const holds = (f) => Boolean(f.state) || (f.used && !f.tidy);
/**
 * Хариулт, зургийг үзлэгийн баримтаас ӨМНӨ устгах цаг (0 = үзлэгтэй нь хамт устна): цуцлагдсан бол эмч үзэх шаардлагагүй, илгээгээгүй
 * зургийг хэн ч үзэхгүй. Илгээсэн асуумжийн хариулт, илгээсэн зураг үлдэнэ (`onlySpare`); бусад файл — орхисон зураг, мөн сангийн хариу нь
 * тасарч бүртгэгдээгүй үлдсэн нь — нэг удаагийн цэвэрлэгээгээр (`tidy`) устана.
 */
export function eraseAt(c) {
  if (!holds(c.form)) return 0;
  if (!held(c)) return c.state === 'cancelled' ? c.cancelledAt + KEEP_CANCELLED_MS : c.endMs;
  if (c.form.state === 'sent' && (c.form.tidy || !c.form.used)) return 0;
  // Эмч зураг дахин хүссэн бол үйлчлүүлэгч тэр хугацаанд оруулж байж болно (formOpen)
  return Math.max(c.endMs + KEEP_DRAFT_MS, c.form.ask ? c.form.ask + OPEN_ASKED_MS : 0);
}
export const onlySpare = (c) => held(c) && c.form.state === 'sent';
/** Санд байх ёстой файл уу (photo-store.js removeAll): бүртгэгдсэн, эсвэл одоогийн үед оруулж байгаа */
export function keeps(c, doc) {
  const listed = new Set(doc.photos.map((p) => p.file));
  return (file) => listed.has(file) || file.startsWith(`${c.form.gen}-`);
}
/**
 * Устгасны дараах товч байдал: хоосон, холбоосын хувилбар хэвээр, файлын үе шинэ.
 * @param {boolean} [byRequest] үйлчлүүлэгчийн хүсэлтээр (админ «Устгах»); хугацаа нь дууссан ноорог өөрөө устсан бол үгүй
 */
export const erased = (c, nowMs, byRequest = false) => ({
  ...readForm({ ver: c.form.ver, used: c.form.used, tidy: true, gen: c.form.gen + 1, quiet: byRequest || c.form.quiet, off: c.form.off }), wiped: c.form.state || byRequest ? nowMs : c.form.wiped,
});

/** Эмч «Үзлэг хийсэн» гэж тэмдэглэж болох уу (зураг дахин хүсэх = flow.js canAsk) */
export const canFinish = (c, nowMs) => c.state === 'booked' && nowMs >= c.startMs - DONE_EARLY_MS;

/**
 * Асуумжийн хуудсанд өгөх мэдээлэл. Өмнө бичсэн хариулт, оруулсан зургийг ХЭЗЭЭ Ч буцаахгүй: холбоос бусдын гарт орсон ч эрүүл мэндийн
 * мэдээлэл харагдахгүй.
 */
export function formView(c, doc, nowMs) {
  const open = formOpen(c, nowMs);
  return {
    state: c.form.state === 'sent' ? 'sent' : open ? 'open' : 'closed',
    open,
    why: open ? '' : c.state === 'booked' ? 'over' : c.state === 'awaiting' ? 'unpaid' : 'cancelled',
    startMs: c.startMs, endMs: c.endMs, passed: nowMs > c.endMs, doctor: c.doctorName, sample: c.sample,
    photos: open ? drafts(c, doc).map((p) => ({ id: p.id, kind: p.kind })) : [],
    room: open ? room(c, doc) : countKinds([]),
    sent: c.form.state === 'sent' ? { at: c.form.at, photos: c.form.photos } : null,
    ask: open && asked(c.form) ? { note: doc.ask.note } : null,
  };
}
