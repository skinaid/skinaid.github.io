/* ==========================================================================
   SKIN AID — admin/video-rules.js («Нүүр хуудас» → «Видео бичлэг»: бичлэг шууд оруулах дүрэм)
   DOM, сүлжээ, сан хэрэглэхгүй цэвэр функцүүд — tools/test/video-rules.test.mjs шалгана:
   · сонгосон файл тохирох эсэх (хэмжээ, төрөл, урт)
   · хэвээр нь (хуулбарлаж) оруулах уу, жижигрүүлэх үү, татгалзах уу
   · жижигрүүлэх хэмжээ, урсгалын хурд; гарсан файл зөв эсэх
   · алдааны код → хэрэглэгчид харагдах монгол бичвэр
   Жижигрүүлэлт, илгээлт өөрөө = admin/video-upload.js. Серверийн дээд хязгаар = api/_lib/video-store.js.
   ========================================================================== */
const MB = 1024 * 1024;

export const VIDEO_LIMITS = Object.freeze({
  sourceBytes: 1024 * MB,   // сонгох файл: 1 GB хүртэл
  seconds: 180,             // 3 минут
  outputBytes: 40 * MB,     // сайтад тавигдах файл — сервер үүнээс томыг авахгүй
  posterBytes: 400 * 1024,  // нүүр зураг — мөн серверийн хязгаар
});

/** Хэвээр нь оруулах (дахин шахахгүй) нөхцөл: аль хэдийн жижиг, хаана ч тоглодог хэлбэртэй */
const AS_IS = Object.freeze({ short: 720, long: 1280, bitrate: 2_500_000, bytes: 20 * MB });
/** Жижигрүүлэх зорилт: одоогийн сайтын бичлэгүүдтэй ижил (540×960 орчим, ~1 Мбит/с) */
const TARGET = Object.freeze({ short: 540, long: 960, fps: 30, bitrate: 1_200_000, bitrateWebkit: 1_600_000, minBitrate: 400_000, bytes: 32 * MB });
export const AUDIO_BITRATE = 96_000;
export const POSTER_SIZE = Object.freeze({ width: 540, height: 960 });

const reject = (code) => ({ action: 'reject', code });
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Файлыг нээхээс өмнөх шалгалт → алдааны код эсвэл null. Төрөл хоосон байж болно (зарим утас) — тэгвэл агуулгаар нь шийднэ. */
export function sourceProblem(file) {
  if (!file || !(file.size > 0)) return 'empty';
  if (file.size > VIDEO_LIMITS.sourceBytes) return 'too_big';
  const type = String(file.type || '').toLowerCase();
  if (type && !type.startsWith('video/') && type !== 'application/octet-stream') return 'not_video';
  return null;
}

/** Харьцааг хадгалж 540×960 (хэвтээ бол 960×540)-д багтаана; томруулахгүй; тэгш тоо (H.264-ийн шаардлага) */
export function targetSize(width, height) {
  const [maxW, maxH] = width > height ? [TARGET.long, TARGET.short] : [TARGET.short, TARGET.long];
  const scale = Math.min(1, maxW / width, maxH / height);
  return { width: even(width * scale), height: even(height * scale) };
}

/**
 * Юу хийх вэ. info = { bytes, duration (с), video: { codec, codecString, width, height (эргүүлсний дараах), bitrate, frameRate,
 * decodable, hdr } | null, audio: { codec, decodable } | null }.
 * → { action: 'reject', code } | { action: 'copy' } | { action: 'convert', width, height, frameRate|null, bitrate, audio: 'none'|'copy'|'encode' }
 * noCopy — хуулах оролдлого бүтээгүй (сав нь тохироогүй) үед: жижигрүүлэх замыг л сонгоно.
 */
export function decide(info, { webkit = false, noCopy = false } = {}) {
  const v = info && info.video;
  if (!v) return reject('not_video');
  const { duration, bytes } = info;
  if (!(duration > 0) || !(v.width > 0) || !(v.height > 0) || !(bytes > 0)) return reject('unreadable');
  if (duration > VIDEO_LIMITS.seconds + 0.5) return reject('too_long');
  const a = info.audio || null;
  const small = Math.min(v.width, v.height) <= AS_IS.short && Math.max(v.width, v.height) <= AS_IS.long;
  const plain = v.codec === 'avc' && /^avc1\.(42|4d|64)/i.test(v.codecString || '') && !v.hdr && (!a || a.codec === 'aac');
  if (!noCopy && plain && small && bytes <= AS_IS.bytes && bytes * 8 / duration <= AS_IS.bitrate) return { action: 'copy' };
  if (!v.decodable) return reject('cannot_decode');
  if (a && a.codec !== 'aac' && !a.decodable) return reject('audio_unsupported');
  const size = targetSize(v.width, v.height);
  const area = Math.min(1, Math.max(0.35, (size.width * size.height) / (TARGET.short * TARGET.long)));
  let bitrate = Math.round((webkit ? TARGET.bitrateWebkit : TARGET.bitrate) * area);
  if (v.bitrate > 0) bitrate = Math.min(bitrate, Math.round(v.bitrate));           // эхээс илүү хурдаар шахах нь зүгээр л том файл
  const budget = Math.floor(TARGET.bytes * 8 / duration) - (a ? AUDIO_BITRATE * 2 : 0);   // урт бичлэг 32 MB-д багтах ёстой
  bitrate = Math.max(TARGET.minBitrate, Math.min(bitrate, budget));
  return { action: 'convert', ...size, frameRate: v.frameRate > TARGET.fps + 0.5 ? TARGET.fps : null, bitrate, audio: !a ? 'none' : a.codec === 'aac' ? 'copy' : 'encode' };
}

/** Хэт том гарсан бол нэг удаа бага хурдаар дахин шахах хурд (null = боломжгүй) */
export function retryBitrate(bitrate, bytes) {
  const next = Math.floor(bitrate * (VIDEO_LIMITS.outputBytes * 0.85) / bytes);
  return next >= TARGET.minBitrate / 2 && next < bitrate ? next : null;
}

/** Илгээхийн өмнө гарсан файлыг шалгана → алдааны код эсвэл null. out/source = decide-ийн info хэлбэр. */
export function outputProblem(out, source) {
  if (!out || !(out.bytes > 0) || !out.video || out.video.codec !== 'avc' || !(out.duration > 0)) return 'output_broken';
  if (Math.abs(out.duration - source.duration) > Math.max(1.5, source.duration * 0.03)) return 'output_broken';
  if (source.audio && !out.audio) return 'audio_lost';
  if (out.audio && out.audio.codec !== 'aac') return 'output_broken';
  if (out.bytes > VIDEO_LIMITS.outputBytes) return 'output_too_big';
  return null;
}

const TEXT = {
  // Сонгосон файл
  empty: 'Файл хоосон байна. Өөр бичлэг сонгоно уу.',
  too_big: 'Файл хэт том байна (1 GB-аас их). Богино эсвэл бага чанартай хувилбарыг сонгоно уу.',
  not_video: 'Энэ файл бичлэг биш байна. Утас, камерын бичлэг (MP4, MOV) сонгоно уу.',
  unreadable: 'Бичлэгийг уншиж чадсангүй. Файл гэмтсэн байж магадгүй — өөр бичлэг сонгоно уу.',
  too_long: 'Бичлэг 3 минутаас урт байна. Богиносгож оруулах эсвэл YouTube-д байршуулаад «Холбоосоор нэмэх»-ээр тавина уу.',
  list_full: 'Бичлэг 20 хүрсэн байна. Нэгийг устгаад дахин оруулна уу.',
  // Хөтөч дотор жижигрүүлэх
  cannot_decode: 'Энэ хөтөч бичлэгийг боловсруулж чадахгүй байна — компьютерын Chrome дээр оролдоно уу.',
  cannot_encode: 'Энэ хөтөч бичлэгийг жижигрүүлж чадахгүй байна — компьютерын Chrome дээр оролдоно уу.',
  audio_unsupported: 'Бичлэгийн дууг боловсруулж чадсангүй — компьютерын Chrome дээр оролдоно уу.',
  audio_lost: 'Жижигрүүлэх үед бичлэгийн дуу алдагдлаа — компьютерын Chrome дээр оролдоно уу.',
  convert_failed: 'Бичлэгийг жижигрүүлэх үед алдаа гарлаа. Дахин оролдоно уу; болохгүй бол компьютерын Chrome дээр оролдоно уу.',
  output_broken: 'Жижигрүүлсэн бичлэг зөв гарсангүй. Дахин оролдоно уу; болохгүй бол компьютерын Chrome дээр оролдоно уу.',
  output_too_big: 'Жижигрүүлсний дараа ч файл хэт том байна. Богино бичлэг сонгоно уу.',
  poster_failed: 'Бичлэгийн нүүр зургийг гаргаж чадсангүй. Дахин оролдоно уу.',
  tool_failed: 'Бичлэг боловсруулах хэрэгслийг ачаалж чадсангүй. Сүлжээгээ шалгаад дахин оролдоно уу.',
  // Илгээх
  stalled: 'Илгээлт зогслоо. Сүлжээгээ шалгаад «Дахин илгээх» дарна уу.',
  upload_failed: 'Файлыг илгээж чадсангүй. Сүлжээгээ шалгаад «Дахин илгээх» дарна уу.',
  upload_refused: 'Хадгалах сан файлыг хүлээж авсангүй. «Дахин илгээх» дарна уу; давтагдвал хөгжүүлэгчид мэдэгдэнэ үү.',
  not_found: 'Файл хадгалах санд хүрээгүй байна. «Дахин илгээх» дарна уу.',
  cancelled: 'Болиулсан.',
  // Сервер (/api/admin-video)
  network: 'Сервертэй холбогдож чадсангүй. Сүлжээгээ шалгаад дахин оролдоно уу.',
  client_timeout: 'Сервер удаан хариулж байна. Дахин оролдоно уу.',
  unauthorized: 'Нэвтрэлтийн хугацаа дууссан. Хуудсаа дахин ачаалж нэвтэрнэ үү.',
  forbidden: 'Энэ бүртгэлд бичлэг оруулах эрх алга.',
  auth_unavailable: 'Нэвтрэлтийг шалгаж чадсангүй. Дахин оролдоно уу.',
  not_configured: 'Бичлэг хадгалах сан хараахан холбогдоогүй байна.',
  no_server: 'Бичлэг оруулах боломж зөвхөн www.skinaid.mn/admin дээр ажиллана.',
  store_full: 'Хадгалах сан дүүрсэн байна. Хэрэггүй бичлэгээ устгаад хадгална уу; оруулаад хадгалаагүй орхисон бичлэгүүд 2–3 хоногт автоматаар цэвэрлэгдэнэ.',
  store_error: 'Хадгалах сантай холбогдож чадсангүй. Дахин оролдоно уу.',
  store_url: 'Хадгалах сангийн хаяг танигдсангүй — хөгжүүлэгчид мэдэгдэнэ үү.',
  content_unavailable: 'Сайтын мэдээллийг уншиж чадсангүй. Дахин оролдоно уу.',
  server_error: 'Серверийн алдаа гарлаа. Дахин оролдоно уу.',
};
/**
 * «Файлыг устга» хүсэлтийн хариуг ангилна. Сервер сайтын хадгалсан жагсаалтад БАЙГАА бичлэгийн файлыг устгалгүй `kept`-д
 * буцаадаг — тэр файл «устсан» биш. → { gone: устсан, used: ашиглагдаж байгаа тул үлдсэн, pending: хариунд дурдагдаагүй }
 * @param {string[]} ids  @param {{ deleted?: unknown, kept?: unknown } | null | undefined} answer
 */
export function deleteOutcome(ids, answer) {
  const has = (list, id) => Array.isArray(list) && list.includes(id);
  const gone = [], used = [], pending = [];
  for (const id of ids) (has(answer && answer.deleted, id) ? gone : has(answer && answer.kept, id) ? used : pending).push(id);
  return { gone, used, pending };
}
/** Устгалын үр дүнгийн мэдэгдэл (gone, used = тоо): ашиглагдаж буй файлыг «устлаа» гэж хэлэхгүй */
export function deleteText(gone, used) {
  if (!used) return 'Хассан бичлэгийн файл хадгалах сангаас устлаа.';
  const kept = 'Сайтын хадгалсан жагсаалтад байгаа ' + used + ' бичлэгийн файлыг устгаагүй (ашиглагдаж байна).';
  return gone ? 'Хассан бичлэгийн файл хадгалах сангаас устлаа. ' + kept : kept;
}

/** Алдааны код → монгол бичвэр (үл мэдэх код → ерөнхий мөр; hasOwn: 'constructor' зэрэг нэр код биш) */
export const videoErrorText = (code) => (typeof code === 'string' && Object.hasOwn(TEXT, code) ? TEXT[code] : 'Бичлэгийг оруулж чадсангүй. Дахин оролдоно уу.');

/** Бэлдсэн файлаа хадгалаад зөвхөн илгээх алхмыг давтаж болох алдаанууд («Дахин илгээх») */
const RESEND = new Set(['stalled', 'upload_failed', 'upload_refused', 'not_found', 'network', 'client_timeout', 'auth_unavailable', 'store_error', 'server_error']);
export const canResend = (code) => RESEND.has(code);

/** Явцын мөр: шат → бичвэр ба нийт явц (0..1). converting=false бол жижигрүүлэх шат алгасагдана. */
export function progressOf(phase, fraction = 0, converting = true) {
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const pct = ' ' + Math.round(f * 100) + '%';
  const split = converting ? 0.6 : 0.1;                    // жижигрүүлэх нь ихэнх цагийг авна
  const stage = {
    check: ['Бичлэгийг шалгаж байна…', 0.02],
    convert: ['Жижигрүүлж байна' + pct + ' — энэ хуудсаа нээлттэй байлгана уу', 0.03 + (split - 0.05) * f],
    poster: ['Нүүр зураг бэлдэж байна…', split],
    upload: ['Илгээж байна' + pct + ' — энэ хуудсаа нээлттэй байлгана уу', split + 0.02 + (0.96 - split) * f],
    verify: ['Хадгалах санд очсоныг шалгаж байна…', 0.99],
    done: ['Бэлэн. Гарчгаа бичээд «Хадгалах» дарна уу.', 1],
  }[phase];
  return stage ? { text: stage[0], value: stage[1] } : { text: '', value: 0 };
}
