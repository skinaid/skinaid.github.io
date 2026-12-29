/* ==========================================================================
   SKIN AID admin — Онлайн үзлэг → «Захидлын загвар»: үйлчлүүлэгч, эмчид очих урилга, сануулга, мэдэгдлийг ИЛГЭЭЛГҮЙ харуулна. Захидлыг
   сервер жинхэнэ кодоороо, жишээ нэр, цагтай үүсгэдэг (api/_lib/consult/admin-api.js → preview) — энд загварын хуулбар байхгүй.
   Захидал нь скриптгүй, тусгаарласан хайрцагт (iframe sandbox) зурагдана. «Өөртөө илгээж үзэх» (preview-send) харж буй загварыг зөвхөн
   нэвтэрсэн админы өөрийнх нь хаяг руу явуулна (хаягийг сервер нэвтрэлтээс авдаг).
   ========================================================================== */
import { $, $$, session, setStatus } from './core.js?v=2c361933';
import { api } from './consult-api.js?v=ee2d04c4';
import { refocus } from './consult-tools.js?v=fee8ad50';
import { errMsg, letterErrMsg } from './consult-lib.js?v=716f18a8';

const el = {
  box: $('#csPreview'), load: $('#csPreviewLoad'), loadMsg: $('#csPreviewLoadMsg'), msg: $('#csPreviewMsg'), body: $('#csPreviewBody'),
  subject: $('#csPreviewSubject'), frame: $('#csPreviewMail'), calendar: $('#csPreviewCalendar'), title: $('#csPreviewTitle'), text: $('#csPreviewText'),
  mails: $$('[data-cs-mail]'), devices: $$('[data-cs-device]'), send: $('#csPreviewSend'), sent: $('#csPreviewSent'),
};

let data = null;           // серверийн хариу
let shown = 'customer';    // сонгосон захидал
/** Google Calendar-ийн урилгатай хамт явдаг захидлууд (сануулга, мэдэгдэлд календарийн бичвэр хамаагүй) */
const INVITES = ['customer', 'doctor', 'moved'];
let gen = 0;               // хуучин / гарсны дараах хариуг хаяна
let outs = 0;              // гарсан тоо: илгээлтийн хожуу хариуг дараагийн хүнд харуулахгүй

const press = (buttons, on) => { for (const b of buttons) { b.classList.toggle('is-active', on(b)); b.setAttribute('aria-pressed', String(on(b))); } };
function paint() {
  // Асуумж ажиллахгүй байхад явахгүй захидлыг сервер өгдөггүй: товч нь ч гарахгүй
  if (data) for (const b of el.mails) b.hidden = !data.mails.some((m) => m.key === b.dataset.csMail);
  const mail = data && data.mails.find((m) => m.key === shown);
  press(el.mails, (b) => b.dataset.csMail === shown);
  el.calendar.hidden = !INVITES.includes(shown);
  el.body.hidden = !mail;
  el.subject.textContent = mail ? mail.subject : '';
  el.title.textContent = mail ? data.calendar.title : '';
  el.text.textContent = mail ? data.calendar.description : '';
  if (mail) el.frame.srcdoc = mail.html; else el.frame.removeAttribute('srcdoc');
}
/** Нээлттэй үед л уншина; нээх бүрд дахин — «Тохиргоо»-нд хадгалсан мэдэгдэл тэр чигээрээ орно */
export async function load() {
  if (!session.user || !el.box.open) return;
  const mine = ++gen;
  el.load.hidden = true;
  if (!data) el.msg.textContent = 'Ачаалж байна…';
  try {
    const j = await api('preview');
    if (mine !== gen) return;
    data = j;
    if (!j.mails.some((m) => m.key === shown)) shown = 'customer';
  } catch (e) {
    if (mine !== gen) return;
    data = null;
    el.loadMsg.textContent = `Загварыг уншиж чадсангүй. ${errMsg(e)}`;
    el.load.hidden = false;
  }
  el.msg.textContent = '';
  paint();
}
export function teardown() {
  gen += 1; outs += 1;
  el.send.disabled = false;
  setStatus(el.sent, '', '');
  data = null; shown = 'customer';
  el.box.open = false;
  el.load.hidden = true;
  el.msg.textContent = '';
  paint();
}

/** Захидал дотроо гүйлгэлтгүй, бүтнээрээ харагдана */
const fit = () => { const page = el.frame.contentDocument?.body; if (page) el.frame.style.height = `${page.offsetHeight + 2}px`; };
el.frame.addEventListener('load', fit);
// Өргөн нь өөрчлөгдөхөд (цонх, цэс, «Компьютер») захидал дахин эвхэгддэг
if (window.ResizeObserver) new ResizeObserver(() => requestAnimationFrame(fit)).observe(el.frame);

for (const b of el.mails) b.addEventListener('click', () => {
  if (shown !== b.dataset.csMail && !el.send.disabled) setStatus(el.sent, '', '');   // өмнөх загварын үр дүн
  shown = b.dataset.csMail;
  paint();
});
/** Хариу хүлээх зуур өөр загвар сонгож болох тул үр дүн нь илгээсэн загвараа нэрлэнэ */
el.send.addEventListener('click', async () => {
  if (!session.user || !data) return;
  const mine = outs;
  const key = shown;
  const name = el.mails.find((b) => b.dataset.csMail === key).textContent;
  el.send.disabled = true;
  setStatus(el.sent, 'Илгээж байна…', '');
  let done;
  try { done = [`«${name}» загварыг ${(await api('preview-send', { key })).to} хаяг руу илгээлээ.`, 'ok']; } catch (e) { done = [letterErrMsg(e, 'Шуудангаа шалгаад, ирээгүй бол дахин дарна уу.'), 'err']; }
  if (mine !== outs) return;
  el.send.disabled = false;
  setStatus(el.sent, ...done);
  refocus(el.send);
});
for (const b of el.devices) b.addEventListener('click', () => { press(el.devices, (x) => x === b); el.frame.classList.toggle('is-phone', b.dataset.csDevice === 'phone'); });
el.box.addEventListener('toggle', load);
window.addEventListener('consult-settings', load);
// Товч нь алга болоход гарын фокус хуудасны эхэнд унахгүй
$('#csPreviewRetry').addEventListener('click', async (e) => { const retry = e.currentTarget; await load(); refocus(el.load.hidden ? el.mails[0] : retry); });
