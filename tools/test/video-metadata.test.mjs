// node --test 'tools/test/*.test.mjs' — оруулсан бичлэгээс дагалдах мэдээлэл (гарчиг, тайлбар, байршил, төхөөрөмж, огноо)
// хасагддаг эсэх. admin/video-upload.js-ийн «хэвээр нь хуулах» замыг ЯГ тэр тохиргоогоор нь Node дээр ажиллуулна (зөвхөн савыг
// нь солино — WebCodecs хэрэггүй). Жижигрүүлэх зам хөтөч шаарддаг тул энд ажиллахгүй, гэхдээ яг ижил `common` тохиргоог
// хэрэглэдэг (доор бичвэрээр нь бэхэлсэн).
// Эх = ЗОХИОМОЛ бичлэг (fixtures/synthetic-tagged.mp4: өнгөт дэвсгэр, 0.5 с, 128×224, дуугүй) — хөтөч дээр үүсгэж, туршилтын
// тэмдэглэгээ (FIXTURE-MARK-…, зохиомол координат) шингээсэн. Сүлжээгүй.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

globalThis.fetch = async () => { throw new Error('тестэд сүлжээ хориотой'); };
const mb = await import(new URL('../../assets/vendor/mediabunny.js', import.meta.url).href);
const upload = readFileSync(new URL('../../admin/video-upload.js', import.meta.url), 'utf8');
const source = readFileSync(new URL('./fixtures/synthetic-tagged.mp4', import.meta.url));

const MARKS = ['FIXTURE-MARK-TITLE', 'FIXTURE-MARK-GPS', 'FIXTURE-MARK-DEVICE', '+47.9212+106.9186/', '2024-05-06'];
const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'utf8'));
const open = (bytes) => new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(new Blob([bytes])) });
/** Хайрцаг бүрийн (mvhd / tkhd / mdhd, version 0) үүсгэсэн, өөрчилсөн цаг */
function times(bytes, box) {
  const buf = Buffer.from(bytes);
  const out = [];
  for (let i = buf.indexOf(box); i >= 0; i = buf.indexOf(box, i + 1)) {
    assert.equal(buf[i + 4], 0, box + ' version 0');
    out.push(buf.readUInt32BE(i + 8), buf.readUInt32BE(i + 12));
  }
  return out;
}

test('the fixture is the pinned synthetic clip and really carries the metadata the test looks for', async () => {
  assert.equal(createHash('sha256').update(source).digest('hex'), '05a2d983a669d68d694033e622595c433383325826576fa8fe4681a5d127dd37');
  for (const mark of MARKS) assert.ok(has(source, mark), mark);
  const input = open(source);
  try {
    const tags = await input.getMetadataTags();
    assert.equal(tags.title, 'FIXTURE-MARK-TITLE');
    assert.ok(tags.comment.includes('+47.9212+106.9186/'));
    assert.equal(tags.artist, 'FIXTURE-MARK-DEVICE');
    assert.ok(tags.date instanceof Date && tags.creationTime instanceof Date);
    assert.ok(times(source, 'mvhd').every((t) => t > 0), 'the source has a creation time');
  } finally { input.dispose(); }
});

test('the upload path writes a clean MP4: no tags, no location, no device, no dates', async () => {
  // Яг эдгээр тохиргоог доор хэрэглэнэ — admin/video-upload.js өөрчлөгдвөл энэ тест мөн өөрчлөгдөх ёстой
  assert.ok(upload.includes("const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });"));
  assert.ok(upload.includes("const common = { input, output, tracks: 'primary', tags: { creationTime: null }, showWarnings: false };"));
  assert.ok(upload.includes("plan.action === 'copy' ? { ...common, copy: { mode: 'forced' } } : {\n      ...common,"), 'both paths share `common`');

  const input = open(source);
  let result;
  try {
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const common = { input, output, tracks: 'primary', tags: { creationTime: null }, showWarnings: false };
    const conversion = await mb.Conversion.init({ ...common, copy: { mode: 'forced' } });
    assert.equal(conversion.isValid, true);
    await conversion.execute();
    result = new Uint8Array(output.target.buffer);
  } finally { input.dispose(); }

  for (const mark of [...MARKS, 'udta', 'ilst', '©nam', '©cmt', '©ART', '©day', '©xyz']) assert.equal(has(result, mark), false, mark);
  for (const box of ['mvhd', 'tkhd', 'mdhd']) {
    const seen = times(result, box);
    assert.ok(seen.length >= 2, box);
    assert.deepEqual([...new Set(seen)], [0], box + ': creation / modification time not written');
  }
  const again = open(result);
  try {
    assert.deepEqual(await again.getMetadataTags(), {});
    // Бичлэг өөрөө хэвээр: ижил кодек, хэмжээ, урт (чанар алдагдахгүй — зөвхөн сав нь шинэ)
    const track = await again.getPrimaryVideoTrack();
    assert.deepEqual([track.codec, track.displayWidth, track.displayHeight, await again.computeDuration()], ['avc', 128, 224, 0.5]);
    assert.equal(await again.getPrimaryAudioTrack(), null);
  } finally { again.dispose(); }
});

test('the upload module reads the picked file and writes to memory only (no URL source, no stream target)', () => {
  // Сан нь сүлжээнээс уншдаг эх (UrlSource), ажилчин урсгал (Worker)-тай ч манай код тэдгээрийг хэрэглэхгүй
  const used = [...new Set(upload.match(/\bmb\.[A-Za-z0-9_]+/g))].sort();
  assert.deepEqual(used, ['mb.ALL_FORMATS', 'mb.BlobSource', 'mb.BufferTarget', 'mb.CanvasSink', 'mb.Conversion', 'mb.Input', 'mb.Mp4OutputFormat', 'mb.Output', 'mb.canEncodeAudio', 'mb.canEncodeVideo']);
});
