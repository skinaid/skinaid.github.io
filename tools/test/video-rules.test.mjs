// node --test 'tools/test/*.test.mjs' — admin/video-rules.js (бичлэг оруулах дүрэм) ба assets/vendor/mediabunny.js-ийн хамгаалалт
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { AssetStamper } from '../lib/assets.mjs';
// admin/*.js нь package.json-гүй .js ES module — admin-lib.test.mjs-тэй адил data: URL-ээр ачаална (импортгүй файл)
const src = readFileSync(new URL('../../admin/video-rules.js', import.meta.url), 'utf8');
const { VIDEO_LIMITS, AUDIO_BITRATE, POSTER_SIZE, sourceProblem, targetSize, decide, retryBitrate, outputProblem, videoErrorText, canResend, progressOf, deleteOutcome, deleteText } =
  await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));

const MB = 1024 * 1024;
const video = (over = {}) => ({ codec: 'avc', codecString: 'avc1.64001f', width: 1080, height: 1920, bitrate: 5_000_000, frameRate: 30, decodable: true, hdr: false, ...over });
const aac = { codec: 'aac', decodable: true };
const info = (over = {}) => ({ bytes: 20 * MB, duration: 30, video: video(), audio: aac, ...over });

test('limits match the server caps and the owner-facing promises', () => {
  assert.equal(VIDEO_LIMITS.sourceBytes, 1024 * MB);
  assert.equal(VIDEO_LIMITS.seconds, 180);
  assert.equal(VIDEO_LIMITS.outputBytes, 41943040);
  assert.equal(VIDEO_LIMITS.posterBytes, 409600);
  assert.deepEqual({ ...POSTER_SIZE }, { width: 540, height: 960 });
  assert.throws(() => { VIDEO_LIMITS.seconds = 999; }, TypeError);
});

test('the server route enforces the same byte caps', () => {
  const store = readFileSync(new URL('../../api/_lib/video-store.js', import.meta.url), 'utf8');
  assert.ok(store.includes(String(VIDEO_LIMITS.outputBytes)) || /40 \* 1024 \* 1024/.test(store), 'video cap (40 MB) in api/_lib/video-store.js');
  assert.ok(store.includes(String(VIDEO_LIMITS.posterBytes)) || /400 \* 1024/.test(store), 'cover cap (400 KB) in api/_lib/video-store.js');
});

test('picked file: empty, too big and non-video files are refused before anything is read', () => {
  assert.equal(sourceProblem(null), 'empty');
  assert.equal(sourceProblem({ size: 0, type: 'video/mp4' }), 'empty');
  assert.equal(sourceProblem({ size: VIDEO_LIMITS.sourceBytes + 1, type: 'video/mp4' }), 'too_big');
  assert.equal(sourceProblem({ size: VIDEO_LIMITS.sourceBytes, type: 'video/mp4' }), null);
  for (const type of ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'VIDEO/MP4', '', 'application/octet-stream']) assert.equal(sourceProblem({ size: 5, type }), null, type);
  for (const type of ['image/jpeg', 'audio/mpeg', 'application/pdf', 'text/html']) assert.equal(sourceProblem({ size: 5, type }), 'not_video', type);
});

test('target size keeps the aspect ratio inside 540×960 (960×540 landscape), never upscales, always even', () => {
  assert.deepEqual(targetSize(1080, 1920), { width: 540, height: 960 });
  assert.deepEqual(targetSize(2160, 3840), { width: 540, height: 960 });
  assert.deepEqual(targetSize(1920, 1080), { width: 960, height: 540 });
  assert.deepEqual(targetSize(1080, 1080), { width: 540, height: 540 });
  assert.deepEqual(targetSize(1080, 1350), { width: 540, height: 676 }, '4:5 → 540×675, rounded to even');
  assert.deepEqual(targetSize(360, 640), { width: 360, height: 640 }, 'smaller sources stay as they are');
  assert.deepEqual(targetSize(1179, 2556), { width: 442, height: 960 }, 'taller than 9:16 is bound by the height');
  for (const [w, h] of [[1081, 1921], [333, 777], [3, 5], [4096, 2160]]) {
    const size = targetSize(w, h);
    assert.ok(size.width % 2 === 0 && size.height % 2 === 0 && size.width >= 2 && size.height >= 2, w + '×' + h);
    assert.ok(size.width <= 960 && size.height <= 960);
  }
});

test('decide: refuse what cannot work, with the reason', () => {
  assert.deepEqual(decide(null), { action: 'reject', code: 'not_video' });
  assert.deepEqual(decide({ bytes: 5, duration: 10, video: null, audio: aac }), { action: 'reject', code: 'not_video' });
  assert.equal(decide(info({ duration: 0 })).code, 'unreadable');
  assert.equal(decide(info({ duration: NaN })).code, 'unreadable');
  assert.equal(decide(info({ video: video({ width: 0 }) })).code, 'unreadable');
  assert.equal(decide(info({ duration: 181 })).code, 'too_long');
  assert.equal(decide(info({ duration: 180.4 })).action, 'convert', 'exactly three minutes is fine');
  assert.equal(decide(info({ video: video({ codec: 'hevc', codecString: 'hvc1.1.6.L120.90', decodable: false }) })).code, 'cannot_decode');
  assert.equal(decide(info({ audio: { codec: 'ac3', decodable: false } })).code, 'audio_unsupported');
  // 3 минутаас урт, жижиг файл ч татгалзана (хуулах замаар ч орохгүй)
  assert.equal(decide(info({ bytes: 5 * MB, duration: 200, video: video({ width: 540, height: 960, bitrate: 200_000 }) })).code, 'too_long');
});

test('decide: an already small H.264 + AAC clip is copied as it is', () => {
  const small = info({ bytes: 6 * MB, duration: 60, video: video({ width: 540, height: 960, bitrate: 700_000 }) });
  assert.deepEqual(decide(small), { action: 'copy' });
  assert.deepEqual(decide({ ...small, audio: null }), { action: 'copy' }, 'no sound is fine');
  assert.equal(decide(small, { noCopy: true }).action, 'convert', 'the copy attempt failed → convert instead');
  assert.deepEqual(decide(info({ bytes: 8.5 * MB, duration: 30, video: video({ width: 720, height: 1280 }) })), { action: 'copy' }, '720×1280 at 2.4 Mbit/s');
  assert.deepEqual(decide(info({ bytes: 6 * MB, duration: 60, video: video({ width: 1280, height: 720 }) })), { action: 'copy' }, 'landscape');
  // Аль нэг нөхцөл зөрвөл жижигрүүлнэ
  const convert = (over, why) => assert.equal(decide({ ...small, ...over }).action, 'convert', why);
  convert({ video: video({ width: 1080, height: 1920 }) }, 'too large in pixels');
  convert({ bytes: 21 * MB, duration: 170 }, 'over 20 MB');
  convert({ bytes: 10 * MB, duration: 30 }, 'over 2.5 Mbit/s');
  convert({ video: video({ width: 540, height: 960, codec: 'hevc', codecString: 'hvc1.1.6.L93.90' }) }, 'not H.264');
  convert({ video: video({ width: 540, height: 960, codec: 'vp9', codecString: 'vp09.00.31.08' }) }, 'not H.264');
  convert({ video: video({ width: 540, height: 960, codecString: 'avc1.6e0028' }) }, 'High 10 profile does not play everywhere');
  convert({ video: video({ width: 540, height: 960, codecString: '' }) }, 'unknown profile');
  convert({ video: video({ width: 540, height: 960, hdr: true }) }, 'HDR');
  convert({ audio: { codec: 'opus', decodable: true } }, 'sound is not AAC');
});

test('decide: conversion target — size, frame rate, bitrate within the 32 MB budget, sound kept', () => {
  const plan = decide(info());
  assert.deepEqual(plan, { action: 'convert', width: 540, height: 960, frameRate: null, bitrate: 1_200_000, audio: 'copy' });
  assert.equal(decide(info(), { webkit: true }).bitrate, 1_600_000, 'WebKit encodes a simpler profile → more bits');
  assert.equal(decide(info({ video: video({ frameRate: 60 }) })).frameRate, 30);
  assert.equal(decide(info({ video: video({ frameRate: 29.97 }) })).frameRate, null, 'never raise the frame rate');
  assert.equal(decide(info({ audio: null })).audio, 'none');
  assert.equal(decide(info({ audio: { codec: 'opus', decodable: true } })).audio, 'encode');
  assert.equal(decide(info({ video: video({ bitrate: 800_000 }) })).bitrate, 800_000, 'never above the source bitrate');
  assert.equal(decide(info({ video: video({ bitrate: 100_000 }) })).bitrate, 400_000, 'floor');
  const tiny = decide(info({ bytes: 30 * MB, duration: 30, video: video({ width: 320, height: 568 }) }));
  assert.deepEqual([tiny.width, tiny.height], [320, 568]);
  assert.ok(tiny.bitrate >= 400_000 && tiny.bitrate < 1_200_000, 'fewer pixels → fewer bits');
  // Хамгийн урт бичлэг (3 мин) ч серверийн 40 MB-аас доогуур гарах ёстой — тооцоогоор 32 MB-д багтаана
  for (const webkit of [false, true]) {
    for (const audio of [aac, null, { codec: 'opus', decodable: true }]) {
      const long = decide(info({ bytes: 900 * MB, duration: 180, audio, video: video({ bitrate: 40_000_000 }) }), { webkit });
      const estimate = (long.bitrate + (audio ? AUDIO_BITRATE * 2 : 0)) * 180 / 8;
      assert.ok(estimate <= 32 * MB, `3 min, webkit=${webkit}: ${Math.round(estimate / MB)} MB`);
      assert.ok(long.bitrate >= 1_000_000, 'still a watchable bitrate');
    }
  }
});

test('output check and the one retry at a lower bitrate', () => {
  const source = info({ duration: 30 });
  const out = (over = {}) => ({ bytes: 5 * MB, duration: 30.02, video: { codec: 'avc' }, audio: { codec: 'aac' }, ...over });
  assert.equal(outputProblem(out(), source), null);
  assert.equal(outputProblem(out({ audio: null }), { ...source, audio: null }), null);
  assert.equal(outputProblem(null, source), 'output_broken');
  assert.equal(outputProblem(out({ bytes: 0 }), source), 'output_broken');
  assert.equal(outputProblem(out({ video: null }), source), 'output_broken');
  assert.equal(outputProblem(out({ video: { codec: 'vp9' } }), source), 'output_broken');
  assert.equal(outputProblem(out({ duration: 20 }), source), 'output_broken', 'cut short');
  assert.equal(outputProblem(out({ duration: 31.4 }), source), null, 'small container differences are fine');
  assert.equal(outputProblem(out({ audio: null }), source), 'audio_lost', 'sound is never dropped silently');
  assert.equal(outputProblem(out({ audio: { codec: 'opus' } }), source), 'output_broken');
  assert.equal(outputProblem(out({ bytes: VIDEO_LIMITS.outputBytes + 1 }), source), 'output_too_big');
  assert.equal(outputProblem(out({ bytes: VIDEO_LIMITS.outputBytes }), source), null);
  const lower = retryBitrate(1_200_000, 50 * MB);
  assert.ok(lower < 1_200_000 && lower > 600_000);
  assert.ok(lower * (50 * MB / 1_200_000) < VIDEO_LIMITS.outputBytes, 'the second try is expected to fit');
  assert.equal(retryBitrate(400_000, 400 * MB), null, 'hopeless → no retry');
});

test('every code has a plain Mongolian sentence; unknown codes get a general one', () => {
  const codes = ['empty', 'too_big', 'not_video', 'unreadable', 'too_long', 'list_full', 'cannot_decode', 'cannot_encode', 'audio_unsupported', 'audio_lost',
    'convert_failed', 'output_broken', 'output_too_big', 'poster_failed', 'tool_failed', 'stalled', 'upload_failed', 'upload_refused', 'not_found', 'cancelled',
    'network', 'client_timeout', 'unauthorized', 'forbidden', 'auth_unavailable', 'not_configured', 'no_server', 'store_full', 'store_error', 'store_url',
    'content_unavailable', 'server_error'];
  const general = videoErrorText('nope');
  for (const code of codes) {
    const text = videoErrorText(code);
    assert.ok(/[А-Яа-яӨөҮүЁё]/.test(text) && text.length > 8, code);
    assert.notEqual(text, general, code);
    assert.ok(!/codec|bitrate|H\.264|token|blob|HTTP/i.test(text), code + ': no jargon');
  }
  for (const odd of ['constructor', 'toString', '', null, undefined, 5]) assert.equal(videoErrorText(odd), general);
  assert.ok(videoErrorText('too_long').includes('3 минут'));
  assert.ok(videoErrorText('cannot_encode').includes('Chrome'));
  // «Дахин илгээх»: зөвхөн илгээх алхмын алдаанд (бэлдсэн файл хэвээр); файлын өөрийнх нь асуудалд биш
  for (const code of ['stalled', 'upload_failed', 'upload_refused', 'not_found', 'network', 'client_timeout', 'store_error', 'server_error', 'auth_unavailable']) assert.ok(canResend(code), code);
  for (const code of ['too_long', 'too_big', 'not_video', 'cannot_encode', 'output_too_big', 'cancelled', 'unauthorized', 'forbidden', 'not_configured', 'store_full', 'store_url']) assert.equal(canResend(code), false, code);
});

test('progress: one bar that only moves forward through the stages', () => {
  const steps = [['check', 0], ['convert', 0], ['convert', 0.5], ['convert', 1], ['poster', 0], ['upload', 0], ['upload', 0.5], ['upload', 1], ['verify', 0], ['done', 0]];
  for (const converting of [true, false]) {
    const values = steps.filter(([phase]) => converting || phase !== 'convert').map(([phase, f]) => progressOf(phase, f, converting).value);
    for (let i = 1; i < values.length; i++) assert.ok(values[i] >= values[i - 1], `converting=${converting}: ${values.join(', ')}`);
    assert.equal(values.at(-1), 1);
    assert.ok(values[0] > 0 && values[0] < 0.1);
  }
  assert.ok(progressOf('convert', 0.42).text.includes('42%'));
  assert.ok(progressOf('upload', 2).text.includes('100%'), 'clamped');
  assert.ok(progressOf('upload', NaN).text.includes('0%'));
  assert.deepEqual(progressOf('unknown'), { text: '', value: 0 });
  assert.ok(progressOf('convert', 0.1).text.includes('нээлттэй'), 'tells the admin to keep the page open');
});

// ---------- «Устгах»: серверийн хариуг үнэнээр нь хэлнэ ----------

test('delete: a file the server kept (still in the saved list) is never reported as deleted', () => {
  const [a, b, c] = ['a'.repeat(32), 'b'.repeat(32), 'c'.repeat(32)];
  assert.deepEqual(deleteOutcome([a, b, c], { deleted: [a], kept: [b] }), { gone: [a], used: [b], pending: [c] });
  assert.deepEqual(deleteOutcome([a, b], { deleted: [a, b], kept: [] }), { gone: [a, b], used: [], pending: [] });
  assert.deepEqual(deleteOutcome([a], { deleted: [], kept: [a] }), { gone: [], used: [a], pending: [] });
  // Хариу хүлээсэн хэлбэргүй / хоосон → юу ч «устсан» биш (дахин оролдоно)
  for (const answer of [null, undefined, {}, { deleted: 'all' }, { deleted: null, kept: 5 }]) {
    assert.deepEqual(deleteOutcome([a, b], answer), { gone: [], used: [], pending: [a, b] }, JSON.stringify(answer));
  }
  // Хүсээгүй id-г хариу дурдсан ч тоохгүй
  assert.deepEqual(deleteOutcome([a], { deleted: [a, c], kept: [b] }), { gone: [a], used: [], pending: [] });

  assert.equal(deleteText(2, 0), 'Хассан бичлэгийн файл хадгалах сангаас устлаа.');
  assert.ok(!deleteText(0, 1).includes('устлаа'), 'nothing was deleted → never says so');
  assert.ok(deleteText(0, 1).includes('1 бичлэгийн файлыг устгаагүй'));
  assert.ok(deleteText(1, 2).startsWith('Хассан бичлэгийн файл хадгалах сангаас устлаа.') && deleteText(1, 2).includes('2 бичлэгийн файлыг устгаагүй'));
});

// ---------- assets/vendor/mediabunny.js: өөрчлөлтгүй хуулбар хэвээр, build хөндөхгүй ----------

test('the vendored library is the pinned upstream file and the build does not rewrite it', () => {
  const path = new URL('../../assets/vendor/mediabunny.js', import.meta.url);
  const bytes = readFileSync(path);
  const sha = createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha, '42d6f069c9a96836f97be3a93a5c4fdceb3695217e04a07bf345ae597c0dc9c4', 'mediabunny 1.66.5 dist/bundles/mediabunny.min.mjs');
  const text = bytes.toString('utf8');
  assert.ok(text.startsWith('/*!\n * Copyright (c) 2026-present, Vanilagy and contributors'), 'licence header kept');
  // Build-ийн хувилбарлагч (?v=) дотор нь нэг ч мөр солихгүй → файл upstream-тай яг ижил хэвээр
  const stamper = new AssetStamper(new URL('../../', import.meta.url).pathname, new Map());
  assert.equal(stamper.stampJs('assets/vendor/mediabunny.js', text), text);
  // Өөр газраас код татдаггүй (import(), importScripts, eval алга). Сан дотор сүлжээнээс уншдаг эх (UrlSource — fetch-ийг
  // заалтаар дууддаг), өөрийн кодоор ажилчин урсгал (Worker) үүсгэх боломж БАЙГАА; манай код аль алийг нь хэрэглэхгүй —
  // tools/test/video-metadata.test.mjs нь admin/video-upload.js-ийн хэрэглэдэг нэрсийг бэхэлсэн (BlobSource, BufferTarget …).
  assert.equal(/\bimport\(|importScripts|XMLHttpRequest|\beval\(|new Function\(|WebSocket|sendBeacon/.test(text), false);
  const notice = readFileSync(new URL('../../assets/vendor/NOTICE.md', import.meta.url), 'utf8');
  assert.ok(notice.includes(sha) && notice.includes('1.66.5') && notice.includes('MPL-2.0') && notice.includes('github.com/Vanilagy/mediabunny'));
});

test('only the admin upload module loads the library, and only on demand', () => {
  const upload = readFileSync(new URL('../../admin/video-upload.js', import.meta.url), 'utf8');
  assert.match(upload, /import\('\/assets\/vendor\/mediabunny\.js(?:\?v=[0-9a-f]+)?'\)/, 'literal dynamic import');
  assert.equal(/^import [^\n]*mediabunny/m.test(upload), false, 'never a static import — the admin must not download 760 KB up front');
  for (const file of ['index.html', 'assets/js/main.js', 'assets/js/site-content.js', 'assets/js/site-content-live.js', 'assets/js/backend.js', 'admin/index.html', 'admin/admin.js', 'admin/m-content.js']) {
    assert.equal(readFileSync(new URL('../../' + file, import.meta.url), 'utf8').includes('mediabunny'), false, file + ' must not reference the library');
  }
});
