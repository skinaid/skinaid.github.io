/* ==========================================================================
   SKIN AID — эмчийн «Онлайн үзлэг» хуудас (online.js): цэвэр хэсэг. DOM, сүлжээгүй — tools/test/consult-doctor-page.test.mjs шууд ачаална.
   Өгөгдөл = api/_lib/consult/doctor-api.js-ийн хариу.
   ========================================================================== */
import { dayMark, errMsg, maybeSent } from './consult-lib.js?v=982a09c5';

const own = (map, key) => (typeof key === 'string' && Object.hasOwn(map, key) ? map[key] : '');

/* ---------- Огноо (Улаанбаатар = UTC+8, зуны цаггүй) ---------- */
const WEEK = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба'];
const local = (ms) => new Date(ms + 8 * 3_600_000);
/** «14:00» */
export const timeText = (ms) => local(ms).toISOString().slice(11, 16);
/** «1-р сарын 12, Мягмар» */
export const dayText = (ms) => { const d = local(ms); return `${d.getUTCMonth() + 1}-р сарын ${d.getUTCDate()}, ${WEEK[d.getUTCDay()]}`; };

/* ---------- Жагсаалт ---------- */
/** Дэлгэрэнгүй → жагсаалтын мөр (серверийн doctor-api.js `row`-той ижил талбарууд) */
export const rowOf = ({ id, state, name, startMs, endMs, doctor, meet, sample, doneAt, quiet, noForm, form }) => ({ id, state, name, startMs, endMs, doctor, meet, sample, doneAt, quiet, noForm, form });
/** Дараагийн хуудасны мөрүүдийг залгана: зааг дээрх ижил цагтай үзлэг хоёр хуудсанд хоюуланд нь ирдэг */
export const append = (rows, more) => [...rows, ...more.filter((r) => !rows.some((x) => x.id === r.id))];
/** Шинэ эхний хуудас + өмнө нь нээсэн хуучин хуудсууд: жагсаалт шинэчлэгдэхэд үзэж байсан мөр алга болохгүй */
export function renew(old, fresh) {
  const tail = old && fresh.next ? old.past.filter((r) => r.endMs <= fresh.next) : [];
  return tail.length ? { ...fresh, past: append(fresh.past, tail), next: old.next } : fresh;
}
/** Ирэх үзлэгүүдийг өдрөөр нь: [{ title, rows }] — ойрын өдөр нь «Өнөөдөр · …», «Маргааш · …» */
export function groups(rows, nowMs) {
  const out = [];
  for (const v of rows) {
    const mark = dayMark(v.startMs, nowMs);
    const title = `${mark ? `${mark} · ` : ''}${dayText(v.startMs)}`;
    const last = out[out.length - 1];
    if (last && last.title === title) last.rows.push(v); else out.push({ title, rows: [v] });
  }
  return out;
}
/** Мөрийн тэмдгүүд: [[бичвэр, өнгө (ok | wait | err | off)], …] */
export function tags(v) {
  const f = v.form;
  const out = [];
  if (v.doneAt) out.push(['Үзлэг хийсэн', 'off']);
  if (v.state === 'cancelled') out.push(['Цуцлагдсан', 'off']);
  else if (!v.doneAt) {
    if (f && f.urgent) out.push(['Яаралтай шинж', 'err']);
    // Мөрийн нэр = цаг захиалсан хүн. Үзлэгт өөр хүн орох бол эмч нээхээсээ өмнө мэднэ
    if (f && (f.child || f.other)) out.push([f.child ? 'Хүүхэд' : 'Өөр хүн орно', 'off']);
    // noForm = асуумж явуулаагүй үзлэг («Туршилт»-ын үед гараар бүртгэсэн): хүлээх зүйлгүй
    if (!f) out.push(v.quiet ? ['Асуумж устгасан', 'off'] : v.noForm ? ['Асуумжгүй', 'off'] : ['Асуумж ирээгүй', 'wait']);
    else if (f.asked) out.push(['Зураг дахин хүссэн', 'wait']);
    else out.push([`Асуумж ирсэн · ${f.photos ? `${f.photos} зураг` : 'зураггүй'}`, 'ok']);
  }
  if (v.sample) out.push(['Туршилт', 'off']);
  return out;
}

/* ---------- Нэг үзлэг ---------- */
/** Баталгаажаагүй / цуцлагдсан үзлэгийг хуучин захидлын холбоосоор нээсэн үед */
const STATE = {
  awaiting: 'Энэ үзлэгийн төлбөр хараахан баталгаажаагүй байна.',
  lapsed: 'Төлбөр төлөгдөөгүй тул энэ цаг чөлөөлөгдсөн.',
  cancelled: 'Энэ үзлэг цуцлагдсан.',
};
export const stateNote = (v) => (v.state === 'cancelled' && v.doneAt ? 'Үзлэг хийсний дараа захиалгыг нь цуцалсан.' : own(STATE, v.state))
  || (v.form && v.form.oldLink ? 'Асуумж и-мэйл хаяг засагдахаас өмнөх холбоосоор ирсэн: өөр хүн бөглөсөн байж болзошгүй. Үзлэгийн эхэнд гол хариултуудыг нь асууж тулгаарай.' : '');
/** Үзлэгт орох хүн: «29 настай, эмэгтэй»; цаг захиалсан хүнээс өөр бол «Үзлэгт орох: Бат Сараа, 7 настай, эмэгтэй» */
export function patientText(p) {
  if (!p) return '';
  const age = !Number.isInteger(p.age) ? '' : p.age ? `${p.age} настай` : '1 нас хүрээгүй';
  const text = [p.name, age, own({ female: 'эмэгтэй', male: 'эрэгтэй' }, p.sex)].filter(Boolean).join(', ');
  return p.name ? `Үзлэгт орох: ${text}` : text;
}
/** Эмч анхаарах хариултууд: яаралтай шинж, жирэмслэлт, харшил г.м. (асуумжийн файлд `mark`, `alert`-тэй сонголтууд) */
export const marked = (rows) => rows.flatMap((s) => s.rows).filter((r) => r.mark);
/** Харуулах дараалал: зөвшөөрлийн алхам (асуумжийн эхнийх) хамгийн сүүлд */
export const ordered = (rows) => [...rows.slice(1), ...rows.slice(0, 1)];
/**
 * Зургийн бүлгүүд: [{ title, photos }]. Дахин авч илгээсэн нь (сүүлийн багц) эхэнд, эм, тосны шошго төгсгөлд. when = огноо форматлагч
 * @param {{ id: string, kind: string, at: number, round: number }[]} photos
 */
export function photoSets(photos, when) {
  const skin = photos.filter((p) => p.kind === 'skin');
  const rounds = [...new Set(skin.map((p) => p.round))].sort((a, b) => b - a);
  const out = rounds.map((r) => {
    const list = skin.filter((p) => p.round === r);
    return { title: r > 1 ? `Нэмж илгээсэн, ${when(Math.max(...list.map((p) => p.at)))}` : rounds.length > 1 ? 'Асуумжтай хамт илгээсэн' : '', photos: list };
  });
  const label = photos.filter((p) => p.kind !== 'skin');
  if (label.length) out.push({ title: 'Эм, тосны шошго', photos: label });
  return out;
}
/** Зураг дахин хүссэн, хариу нь ирээгүй байдал (серверийн `visit.ask`); захидал нь очоогүй бол эмч мэдэх ёстой. when = огноо форматлагч */
export function askText(ask, when) {
  if (!ask || !ask.open) return '';
  const mail = own({ waiting: ' Захидал нь удахгүй явна.', sending: ' Захидал нь явж байна.', unsure: ' Захидал нь очсон эсэх тодорхойгүй: дахин хүсэж болно.' }, ask.mail);
  return `Зураг дахин хүссэн: ${when(ask.at)}. Үйлчлүүлэгч хараахан илгээгээгүй.${mail}${ask.note ? `\nТайлбар: ${ask.note}` : ''}`;
}
/** «Хүсэлт илгээх» дарсны дараах өгүүлбэр: захидал үнэхээр явсан бол л «очно» гэнэ */
export function askDone(v) {
  if (v.sample) return 'Хүсэлтийг хадгаллаа. Туршилтын үзлэгт захидал явдаггүй.';
  return v.ask && v.ask.mail === 'sent' ? 'Хүсэлтийг илгээлээ. Үйлчлүүлэгчид захидал очно.' : 'Хүсэлтийг хадгаллаа. Захидлынх нь байдлыг зургийн дээр харна уу.';
}
/** Эмчийн түгээмэл хүсэлт: дарахад тайлбарт нэмэгдэнэ */
export const ASK_HINTS = Object.freeze(['Илүү ойроос, тод авна уу.', 'Өдрийн гэрэлд дахин авна уу.', 'Эрүүл арьстай нь хамт авна уу.']);
/** Тайлбарт өгүүлбэр нэмнэ (давхардуулахгүй, хязгаараас хэтрүүлэхгүй) */
export function addHint(note, hint, max) {
  const cur = note.trim();
  const next = cur ? `${cur} ${hint}` : hint;
  return cur.includes(hint) || next.length > max ? note : next;
}

/* ---------- Алдаа ---------- */
const TEXT = {
  not_found: 'Энэ үзлэг танд харагдахгүй байна. Цуцлагдсан, устсан эсвэл өөр эмчид шилжсэн байж болзошгүй.',
  photo_gone: 'Энэ зураг устгагдсан байна.',
  not_ready: 'Асуумж, зургийн хэсэг хараахан ажиллаж эхлээгүй байна.',
  closed: 'Одоо энэ үйлдлийг хийх боломжгүй болсон байна. «Шинэчлэх» дарж төлвийг харна уу.',
  busy: 'Энэ үзлэг дээр өөр ажил явж байна. Түр хүлээгээд дахин дарна уу.',
  too_long: 'Тайлбар хэт урт байна.',
};
/** Уншихад гарсан алдаа */
export const readErr = (e) => own(TEXT, e && e.apiCode) || errMsg(e);
/** Үйлдлийн алдаа: хариу ирээгүй бол хийгдсэн БАЙЖ БОЛЗОШГҮЙ — «дахин дар» гэхийн оронд шалгуулна */
export const actErr = (e) => (maybeSent(e) ? 'Хариу ирсэнгүй: хийгдсэн эсэх тодорхойгүй. «Шинэчлэх» дарж шалгана уу.' : readErr(e));
/** Google-ээр нэвтрэх цонхны алдаа (Firebase-ийн код) */
export function signInErr(code) {
  if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(code)) return 'Нэвтрэх цонх хаагдлаа. Дахин оролдоно уу.';
  if (code === 'auth/network-request-failed') return 'Сүлжээний алдаа. Интернэт холболтоо шалгана уу.';
  // Захидлын апп дотор нээсэн хуудсанд Google нэвтрэх цонх нээгдэхгүй
  return `Нэвтрэх цонх нээгдсэнгүй. Энэ хуудсыг Safari эсвэл Chrome дээр нээгээд дахин оролдоно уу${typeof code === 'string' && code ? ` (${code})` : ''}.`;
}
