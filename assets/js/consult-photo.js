/* ==========================================================================
   SKIN AID — consult-photo.js (ES module)
   «Онлайн үзлэг»-ийн асуумжид оруулах ЗУРГИЙГ хөтөч дээр бэлтгэнэ: нээх → багасгах → JPEG болгох → илт муу эсэхийг шалгах.
   Анхны файл төхөөрөмжөөс ГАРАХГҮЙ: canvas-аар дахин зурж кодолдог тул байршил (GPS), камерын мэдээлэл хасагдана (сервер мөн
   хасдаг — api/_lib/consult/jpeg.js). Автомат шалгалт зөвхөн илэрхий муу зургийг барьж АНХААРУУЛНА, хориглохгүй: эцсийн үгийг эмч хэлнэ.
   Тест: tools/test/consult-photo-page.test.mjs
   ========================================================================== */
import { PHOTO } from './consult-form-schema.js?v=dcb8c08e';

/** Хүлээж авахгүй шалтгаан → consult-form.js бичвэр болгоно: open = нээгдээгүй (HEIC, эвдэрсэн, зураг биш) · small = хэт жижиг · narrow = хэт урт, нарийн (панорам) */
export class PhotoError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const THUMB = 220;                    // жагсаалтад харагдах жижиг хувилбар (урт тал)
const LOOK = 1000;                    // шалгалт хийх хэмжээ (урт тал)
const GRID = 6;                       // зургийг 6×6 хэсэгт хувааж, хамгийн тод хэсгээр нь дүгнэнэ
const TRIES = [[PHOTO.side, .86], [PHOTO.side, .74], [2000, .7], [1600, .66]];

/** Харьцааг нь хадгалж `side`-д багтаана (томруулахгүй) */
export function fit(w, h, side) {
  const k = Math.min(1, side / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/**
 * Илт бүдэг, харанхуй эсэх (RGBA цэгүүдээс). Ирмэгийн тод байдлыг (Лаплас) хэсэг бүрээр хэмжиж ХАМГИЙН ТОД хэсгийг авна: ард нь
 * бүдгэрсэн, арьс нь гөлгөр боловч голдоо тод зургийг «бүдэг» гэхгүй.
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} img
 * @returns {{ light: number, sharp: number }}
 */
export function measure({ data, width: w, height: h }) {
  const grey = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < grey.length; i += 1) {
    grey[i] = data[i * 4] * .299 + data[i * 4 + 1] * .587 + data[i * 4 + 2] * .114;
    sum += grey[i];
  }
  let sharp = 0;
  for (let gy = 0; gy < GRID; gy += 1) {
    for (let gx = 0; gx < GRID; gx += 1) {
      const x1 = Math.max(1, Math.floor(gx * w / GRID)), x2 = Math.min(w - 1, Math.floor((gx + 1) * w / GRID));
      const y1 = Math.max(1, Math.floor(gy * h / GRID)), y2 = Math.min(h - 1, Math.floor((gy + 1) * h / GRID));
      let s = 0, ss = 0, n = 0;
      for (let y = y1; y < y2; y += 1) {
        for (let x = x1; x < x2; x += 1) {
          const at = y * w + x;
          const v = grey[at - 1] + grey[at + 1] + grey[at - w] + grey[at + w] - 4 * grey[at];
          s += v; ss += v * v; n += 1;
        }
      }
      if (n) sharp = Math.max(sharp, ss / n - (s / n) ** 2);
    }
  }
  return { light: sum / grey.length, sharp };
}
/** Сайтын 38 жинхэнэ зураг дээр туршсан: тод зураг ≥ 187; нягтрал нь 4 дахин буурсан мэт бүдгэрсэн зураг ихэнхдээ < 20, 6 дахин бол бараг бүгд */
export const DARK = 45;
export const BLUR = 16;
/** @returns {''|'dark'|'blur'} */
export const judge = (m) => (m.light < DARK ? 'dark' : m.sharp < BLUR ? 'blur' : '');

const load = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new PhotoError('open'));
  img.src = url;
});
function draw(source, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: w <= LOOK });
  if (!ctx) throw new PhotoError('open');
  ctx.fillStyle = '#fff';               // тунгалаг PNG хар дэвсгэртэй болохгүй
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  return { canvas, ctx };
}
const jpeg = (canvas, quality) => new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', quality); });
/** iPhone canvas-ийн санах ойг цэвэрлэгч ажиллатал чөлөөлдөггүй: хэд хэдэн зураг дараалан оруулахад хуудас унахаас сэргийлнэ */
const drop = (canvas) => { canvas.width = 0; canvas.height = 0; };

/**
 * @param {Blob} file сонгосон эсвэл дөнгөж авсан зураг
 * @returns {Promise<{ blob: Blob, thumb: string, warn: ''|'dark'|'blur' }>}
 */
export async function preparePhoto(file) {
  if (file.type && !/^image\/(?!svg)/.test(file.type)) throw new PhotoError('open');
  const url = URL.createObjectURL(file);
  try {
    const img = await load(url);        // хөтөч зургийн эргэлтийг (EXIF) өөрөө тооцно
    const [w, h] = fit(img.naturalWidth, img.naturalHeight, PHOTO.side);
    if (Math.min(w, h) < PHOTO.minSide) throw new PhotoError(Math.min(img.naturalWidth, img.naturalHeight) < PHOTO.minSide ? 'small' : 'narrow');
    const look = draw(img, ...fit(w, h, LOOK));
    const warn = judge(measure(look.ctx.getImageData(0, 0, look.canvas.width, look.canvas.height)));
    const small = draw(look.canvas, ...fit(w, h, THUMB));
    const thumb = small.canvas.toDataURL('image/jpeg', .7);
    drop(look.canvas);
    drop(small.canvas);
    for (const [side, quality] of TRIES) {
      const full = draw(img, ...fit(w, h, side));
      const blob = await jpeg(full.canvas, quality);
      drop(full.canvas);
      if (blob && blob.type === 'image/jpeg' && blob.size <= PHOTO.bytes) return { blob, thumb, warn };
    }
    throw new PhotoError('open');
  } finally {
    URL.revokeObjectURL(url);
  }
}
