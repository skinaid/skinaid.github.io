/* ==========================================================================
   SKIN AID — admin/video-upload.js («Нүүр хуудас» → «Видео бичлэг» → «Бичлэг оруулах»)
   Сонгосон бичлэгийг ХӨТӨЧ ДОТОР шалгаж, шаардлагатай бол жижигрүүлж (H.264 + AAC, 540×960 орчим), нүүр зургийг нь
   гаргаад хадгалах сан (Vercel Blob) руу ШУУД илгээнэ. Сервер (/api/admin-video) зөвхөн богино хугацааны зөвшөөрөл
   өгч, файл очсоныг шалгаж, устгана — файлын нэр, төрөл, дээд хэмжээг сервер тогтооно (энэ код сонгохгүй).
     шалгах → (жижигрүүлэх | хэвээр нь хуулах) → гарсан файлыг шалгах → нүүр зураг → зөвшөөрөл → илгээх → шалгах
   Дүрэм, хязгаар, алдааны бичвэр = admin/video-rules.js. Жижигрүүлэх сан = assets/vendor/mediabunny.js (760 KB):
   зөвхөн файл сонгох үед ачаална. Бэлдсэн файл санах ойд үлдэх тул илгээлт тасарвал дахин жижигрүүлэхгүй.
   ========================================================================== */
import { session } from './core.js?v=2c361933';
import { VIDEO_LIMITS, AUDIO_BITRATE, POSTER_SIZE, sourceProblem, decide, retryBitrate, outputProblem } from './video-rules.js?v=60e6be02';

const ENDPOINT = '/api/admin-video';
const API_TIMEOUT_MS = 30_000;
/** Дэлгэц харагдаж байхад ийм хугацаанд нэг ч байт явахгүй бол илгээлтийг таслана (далд үед тоолохгүй — утас цагийг зогсоодог) */
const STALL_SECONDS = 60;

const fail = (code) => Object.assign(new Error(code), { code });
const codeOf = (error, fallback) => (error && typeof error.code === 'string' && !error.code.includes('/') ? error.code : fallback);

/** POST /api/admin-video. Дуудлага бүрд token-оо шинээр авна (getIdToken хугацаа дөхвөл өөрөө сэргээдэг). Алдаа: { code } */
export async function videoApi(action, payload = {}) {
  if (!session.user) throw fail('unauthorized');
  let token;
  try { token = await session.user.getIdToken(); } catch (_) { throw fail('unauthorized'); }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), API_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }), cache: 'no-store', signal: ctl.signal });
  } catch (_) { throw fail(ctl.signal.aborted ? 'client_timeout' : 'network'); } finally { clearTimeout(timer); }
  let body = null;
  try { body = await res.json(); } catch (_) { body = null; }
  // JSON биш хариу: 404/405/501 = энэ хаяг дээр серверийн функц алга (локал, урьдчилсан хувилбар); бусад = серверийн алдаа
  if (!body || typeof body !== 'object' || (!body.ok && typeof body.error !== 'string')) throw fail([404, 405, 501].includes(res.status) ? 'no_server' : 'server_error');
  if (!res.ok || !body.ok) throw fail(body.error);
  return body;
}

/** Оруулах боломж бэлэн эсэх → { ok: true, limits } | { ok: false, code } */
export const videoStatus = () => videoApi('status').then((body) => ({ ok: true, limits: body.limits || null }), (error) => ({ ok: false, code: codeOf(error, 'server_error') }));

const chunks = (ids) => Array.from({ length: Math.ceil(ids.length / 20) }, (_, i) => ids.slice(i * 20, i * 20 + 20));
/** Файлууд хадгалах санд байгаа эсэх → { [id]: { url, bytes } | null } */
export async function verifyVideos(ids) {
  const files = {};
  for (const part of chunks(ids)) Object.assign(files, (await videoApi('verify', { ids: part })).files || {});
  return files;
}
/** Сайтын хадгалсан жагсаалтад БАЙХГҮЙ файлуудыг устгана (байгааг нь сервер өөрөө үлдээнэ)
 *  → { deleted: устгасан id-ууд, kept: ашиглагдаж байгаа тул үлдээсэн id-ууд } (ангилал: video-rules.js deleteOutcome) */
export async function deleteVideos(ids) {
  const deleted = [], kept = [];
  for (const part of chunks(ids)) {
    const body = await videoApi('delete', { ids: part });
    if (Array.isArray(body.deleted)) deleted.push(...body.deleted);
    if (Array.isArray(body.kept)) kept.push(...body.kept);
  }
  return { deleted, kept };
}

let library = null;
const loadLibrary = () => (library ??= import('/assets/vendor/mediabunny.js?v=c5909dd3').catch(() => { library = null; throw fail('tool_failed'); }));
/** Safari болон iPhone/iPad-ийн бүх хөтөч (WebKit): H.264-ийг энгийн горимоор шахдаг тул арай их урсгал өгнө */
const isWebkit = () => /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\/|OPR\/|Android/.test(navigator.userAgent);

const open = (mb, blob) => new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(blob) });
const close = (input) => { try { input.dispose(); } catch (_) { /* аль хэдийн хаагдсан */ } };

/** Файлын бүтэц → video-rules.js-ийн `info`; бичлэг гэж уншигдахгүй бол null */
async function inspect(mb, blob) {
  const input = open(mb, blob);
  try {
    if (!await input.canRead()) return null;
    const v = await input.getPrimaryVideoTrack();
    if (!v) return { bytes: blob.size, duration: 0, video: null, audio: null };
    const a = await input.getPrimaryAudioTrack();
    const duration = await input.computeDuration();
    const stats = await v.computePacketStats(150).catch(() => null);
    return {
      bytes: blob.size,
      duration,
      video: {
        codec: v.codec,
        codecString: (await v.getCodecParameterString().catch(() => null)) || '',
        width: v.displayWidth,
        height: v.displayHeight,
        bitrate: (stats && stats.averageBitrate) || 0,
        frameRate: (stats && stats.averagePacketRate) || 0,
        decodable: await v.canDecode().catch(() => false),
        hdr: await v.hasHighDynamicRange().catch(() => false),
      },
      audio: a ? { codec: a.codec, decodable: await a.canDecode().catch(() => false), channels: a.numberOfChannels, sampleRate: a.sampleRate } : null,
    };
  } finally { close(input); }
}

/** Бичлэгийн зам хасагдсан шалтгаан → алдааны код */
function discardCode(discarded) {
  const of = (type) => (discarded.find((d) => d.track && d.track.type === type) || {}).reason;
  const video = of('video');
  if (video === 'cannot_copy') return 'cannot_copy';
  if (video === 'no_encodable_target_codec') return 'cannot_encode';
  if (video) return 'cannot_decode';
  return of('audio') ? 'audio_unsupported' : 'convert_failed';
}

/** plan.action === 'copy': зөвхөн савыг нь цэвэр MP4 болгоно (чанар хэвээр); 'convert': жижигрүүлнэ. Мета өгөгдөл (байршил г.м.) хасагдана. */
async function convert(mb, blob, plan, onProgress, signal) {
  const input = open(mb, blob);
  try {
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    // tags: эх файлын тайлбар мэдээлэл (гарчиг, байршил, төхөөрөмж г.м.)-ийг ХУУЛАХГҮЙ; creationTime: null = үүсгэсэн цагийг ч бичихгүй
    const common = { input, output, tracks: 'primary', tags: { creationTime: null }, showWarnings: false };
    const conversion = await mb.Conversion.init(plan.action === 'copy' ? { ...common, copy: { mode: 'forced' } } : {
      ...common,
      video: { width: plan.width, height: plan.height, fit: 'fill', codec: 'avc', bitrate: plan.bitrate, forceTranscode: true, ...(plan.frameRate ? { frameRate: plan.frameRate } : {}) },
      // AAC дууг хэвээр нь хуулна; бусдыг AAC болгоно (стерео хүртэл)
      audio: (track) => (track.codec === 'aac' ? {} : { codec: 'aac', bitrate: AUDIO_BITRATE, numberOfChannels: Math.min(2, track.numberOfChannels || 2) }),
    });
    if (!conversion.isValid) throw fail(discardCode(conversion.discardedTracks || []));
    conversion.onProgress = (progress) => onProgress(progress);
    const stop = () => { conversion.cancel().catch(() => {}); };
    signal.addEventListener('abort', stop, { once: true });
    try { await conversion.execute(); } finally { signal.removeEventListener('abort', stop); }
    if (signal.aborted) throw fail('cancelled');
    return new Blob([output.target.buffer], { type: 'video/mp4' });
  } catch (error) {
    throw fail(signal.aborted ? 'cancelled' : codeOf(error, 'convert_failed'));
  } finally { close(input); }
}

/** Нүүр зураг: ~1 дэх секундийн кадр, 540×960 JPEG (хэвтээ бичлэг бол дээр доороо хар зурвастай) */
async function makePoster(mb, blob) {
  const input = open(mb, blob);
  try {
    const track = await input.getPrimaryVideoTrack();
    // Кадр гаргах чадваргүй хөтөч (хуучин хөтөч): «дахин оролд» биш, «өөр хөтөч дээр оролд» гэж хэлнэ
    if (!track || !await track.canDecode().catch(() => false)) throw fail('cannot_decode');
    const duration = await input.computeDuration();
    const sink = new mb.CanvasSink(track, { width: POSTER_SIZE.width, height: POSTER_SIZE.height, fit: 'contain' });
    let frame = null;
    for (const at of [Math.min(1, duration / 2), duration / 2, 0]) {
      frame = await sink.getCanvas(at).catch(() => null);
      if (frame) break;
    }
    if (!frame) throw fail('poster_failed');
    const flat = document.createElement('canvas');
    flat.width = POSTER_SIZE.width;
    flat.height = POSTER_SIZE.height;
    const ctx = flat.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(frame.canvas, 0, 0, flat.width, flat.height);
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      const jpeg = await new Promise((resolve) => flat.toBlob(resolve, 'image/jpeg', quality));
      if (jpeg && jpeg.type === 'image/jpeg' && jpeg.size > 0 && jpeg.size <= VIDEO_LIMITS.posterBytes) return jpeg;
    }
    throw fail('poster_failed');
  } catch (error) {
    throw fail(codeOf(error, 'poster_failed'));
  } finally { close(input); }
}

/** Зөвшөөрөгдсөн хаяг руу шууд илгээнэ (PUT). Явц, болиулах, гацсаныг илрүүлэх. */
function put(target, blob, type, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let idle = 0;
    const done = (error) => {
      clearInterval(watch);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error); else resolve();
    };
    const cancel = () => { xhr.abort(); done(fail('cancelled')); };
    const watch = setInterval(() => {
      if (document.visibilityState !== 'visible' || ++idle < STALL_SECONDS) return;
      xhr.abort();
      done(fail('stalled'));
    }, 1000);
    if (signal.aborted) { done(fail('cancelled')); return; }
    signal.addEventListener('abort', cancel, { once: true });
    xhr.upload.addEventListener('progress', (event) => { idle = 0; if (event.lengthComputable && event.total) onProgress(event.loaded / event.total); });
    xhr.addEventListener('load', () => done(xhr.status >= 200 && xhr.status < 300 ? null : fail(xhr.status >= 500 ? 'upload_failed' : 'upload_refused')));
    xhr.addEventListener('error', () => done(fail('upload_failed')));
    xhr.addEventListener('timeout', () => done(fail('stalled')));
    xhr.open('PUT', target.url);
    xhr.setRequestHeader('Content-Type', type);
    for (const [name, value] of Object.entries(target.headers || {})) xhr.setRequestHeader(name, String(value));
    // Хадгалах сангийн өөрийн хөтчийн клиент биеийн хэмжээг энэ толгойгоор давхар мэдэгддэг — яг адилхан илгээнэ
    if (target.headers) xhr.setRequestHeader('x-content-length', String(blob.size));
    xhr.send(blob);
  });
}

/**
 * Нэг бичлэг оруулах ажил. onState(phase, fraction, converting) — явц (video-rules.js progressOf).
 * run() → { id, url } (хадгалах санд очиж, шалгагдсан). Алдаа: { code }. Илгээх алхам бүтэлгүйтвэл run()-ийг дахин дуудаж
 * болно — бэлдсэн файл хэвээр (prepared = true). cancel() хийсний дараа ажил дуусна.
 */
export function createVideoJob(file, onState) {
  const ctl = new AbortController();
  const { signal } = ctl;
  let prepared = null;    // { video, poster, converting }
  let running = false;
  let permitId = null;    // зөвшөөрөл авсан боловч дуусаагүй оролдлогын файл — бүтэлгүйтвэл арилгана
  let sentinel = null;

  const state = (phase, fraction, converting) => { if (!signal.aborted) onState(phase, fraction, converting); };
  const check = () => { if (signal.aborted) throw fail('cancelled'); };
  // Дэлгэц унтарвал хөтөч ажлыг зогсоодог: ажиллаж байх үед дэлгэцийг сэрүүн байлгана (дэмждэг хөтөч дээр)
  const awake = async () => {
    try { if (running && navigator.wakeLock && document.visibilityState === 'visible') sentinel = await navigator.wakeLock.request('screen'); } catch (_) { sentinel = null; }
  };
  const asleep = () => { try { if (sentinel) sentinel.release(); } catch (_) { /* аль хэдийн суларсан */ } sentinel = null; };

  async function prepare() {
    state('check', 0, true);
    const problem = sourceProblem(file);
    if (problem) throw fail(problem);
    const mb = await loadLibrary();
    check();
    const info = await inspect(mb, file).catch(() => null);
    check();
    if (!info) throw fail(String(file.type || '').startsWith('video/') ? 'unreadable' : 'not_video');
    const webkit = isWebkit();
    let plan = decide(info, { webkit });
    if (plan.action === 'reject') throw fail(plan.code);
    let video = null;
    if (plan.action === 'copy') {
      try { video = await convert(mb, file, plan, (p) => state('convert', p, false), signal); } catch (error) {
        if (error.code !== 'cannot_copy') throw error;
        plan = decide(info, { webkit, noCopy: true });   // хуулж болохгүй сав → жижигрүүлэх зам
        if (plan.action === 'reject') throw fail(plan.code);
      }
    }
    const converting = plan.action === 'convert';
    if (converting) {
      if (!await mb.canEncodeVideo('avc', { width: plan.width, height: plan.height, bitrate: plan.bitrate }).catch(() => false)) throw fail('cannot_encode');
      if (plan.audio === 'encode' && !await mb.canEncodeAudio('aac', { numberOfChannels: Math.min(2, info.audio.channels || 2), sampleRate: info.audio.sampleRate || 48000, bitrate: AUDIO_BITRATE }).catch(() => false)) throw fail('audio_unsupported');
      video = await convert(mb, file, plan, (p) => state('convert', p, true), signal);
      const lower = video.size > VIDEO_LIMITS.outputBytes ? retryBitrate(plan.bitrate, video.size) : null;
      if (lower) video = await convert(mb, file, { ...plan, bitrate: lower }, (p) => state('convert', p, true), signal);   // хэт том гарвал нэг удаа бага урсгалаар
    }
    check();
    const bad = outputProblem(await inspect(mb, video).catch(() => null), info);
    check();
    if (bad) throw fail(bad);
    state('poster', 0, converting);
    const poster = await makePoster(mb, video);
    check();
    return { video, poster, converting };
  }

  async function send() {
    const { video, poster, converting } = prepared;
    state('upload', 0, converting);
    const permit = await videoApi('start');
    permitId = permit.id;
    check();
    await put(permit.poster, poster, 'image/jpeg', () => {}, signal);
    await put(permit.video, video, 'video/mp4', (p) => state('upload', p, converting), signal);
    state('verify', 0, converting);
    const files = await verifyVideos([permit.id]);
    check();
    const found = files[permit.id];
    if (!found || typeof found.url !== 'string') throw fail('not_found');
    permitId = null;
    return { id: permit.id, url: found.url };
  }

  const onVisible = () => { if (document.visibilityState === 'visible') awake(); };
  return {
    get prepared() { return !!prepared; },
    cancel() { ctl.abort(); },
    async run() {
      if (running) throw fail('convert_failed');
      check();
      running = true;
      document.addEventListener('visibilitychange', onVisible);
      await awake();
      try {
        if (!prepared) prepared = await prepare();
        return await send();
      } catch (error) {
        // Хагас очсон файлыг арилгана (сайтын жагсаалтад байхгүй тул сервер устгана); амжихгүй бол шөнийн цэвэрлэгээ авна
        if (permitId) { const id = permitId; permitId = null; deleteVideos([id]).catch(() => {}); }
        throw fail(signal.aborted ? 'cancelled' : codeOf(error, prepared ? 'upload_failed' : 'convert_failed'));
      } finally {
        running = false;
        document.removeEventListener('visibilitychange', onVisible);
        asleep();
      }
    },
  };
}
