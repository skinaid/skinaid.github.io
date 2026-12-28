/* ==========================================================================
   SKIN AID — booking-consult.js (ES module)
   «Онлайн үзлэг»-ийн захиалгын нэмэлт хэсэг. booking.js үүнийг ЗӨВХӨН туршилтын холбоостой (/#onlain-uzleg=<түлхүүр>), эсвэл
   эмнэлэг бүх зочинд нээсэн үед ачаална — бусад үед энэ файл татагдахгүй.

   Юу нэмдэг вэ (захиалга үүсгэх, QPay нь booking.js-д хэвээр):
   - «Онлайн үзлэг авах» товч; овог заавал; и-мэйл (бичгийн алдааны сануулгатай); 2 нөхцөл + чагт.
   - Захиалга UB Beauty-д үүсмэгц манай серверт (POST /api/consult) бүртгэнэ. БҮРТГЭГДЭЭГҮЙ бол QR харуулахгүй:
     төлбөр төлсөн атлаа урилгагүй үлдэх ёсгүй.
   - Төлсний дараа: урилга явсан эсэх, «Асуумж бөглөх», Meet холбоос, «И-мэйл засах». Урилгыг СЕРВЕР илгээдэг — хөтчөө хаасан ч явна.
   Нэр, и-мэйлийн дүрэм сервертэй нэг файл: consult-rules.js. Тест: tools/test/booking-consult.test.mjs
   ========================================================================== */
import { cleanEmail, cleanName, CONSULT_SERVICE_ID, EMAIL_MAX, emailHint, enoughNotice, isConsultService, maskEmail, NAME_MAX } from './consult-rules.js?v=6385fbb0';

const API = '/api/consult';
/** Хариуг хэр удаан хүлээх вэ: «status», «fix-email» нь урилга илгээж дуустал хүлээдэг, бусад нь богино ажил */
const CALL_MS = { config: 8000, start: 15000, status: 25000, 'fix-email': 25000 };
const START_RETRY_MS = [1500, 4000];                 // бүртгэх автомат давталт
const TIP_MS = 300;                                  // и-мэйлийн алдааны сануулга талбараас гарснаас хойш
const FAST_MS = 5000, FAST_FOR = 120000;             // урилгын байдлыг эхний 2 минут 5 секунд тутам,
const SLOW_MS = 20000, WATCH_FOR = 900000;           // дараа нь 15 минут хүртэл 20 секунд тутам асууна
const STALE_MS = 180000;                             // үүнээс удсан таб руу буцаж ирэхэд байдлыг заавал дахин асууна
const SENDER = 'sales.skinaid@gmail.com';
const MEET = /^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i;
const FORM = /^https:\/\/www\.skinaid\.mn\/online-uzleg\/asuumj#[\w.-]+$/;
/** Дахин оролдоход засрах алдаа */
const TEMPORARY = new Set(['network', 'busy', 'server_error']);
/** Өөрөө дахин оролдох: дөнгөж үүссэн захиалга серверийн уншилтад хараахан харагдаагүй байж болно */
const AGAIN = new Set([...TEMPORARY, 'not_found']);

class CallError extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function call(body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), CALL_MS[body.action]);
  let data = null;
  try {
    const res = await fetch(API, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', signal: ctrl.signal,
    });
    data = await res.json();
  } catch (_) {
    throw new CallError('network');
  } finally {
    clearTimeout(timer);
  }
  if (data && data.ok === true) return data;
  throw new CallError(data && typeof data.error === 'string' ? data.error : 'network');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param h booking.js-ээс: { form, el, key, esc, tel, phone, contacts(), announce(t), sync() (илгээх товчийг шинэчилнэ),
 *   pick(serviceId), reveal() (#ub-done-г харуулна), remember() (дахин ачаалахад үргэлжлүүлэх мэдээллийг хадгална),
 *   started() (маягтыг бөглөж эхэлсэн үү), recheck() (дэлгэц дэх цаг хуучирсан бол UB Beauty-ээс дахин уншиж зурна) }
 */
export function createConsult(h) {
  const { form, el, esc } = h;
  const node = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const call7600 = `<a href="${h.tel}">${h.phone}</a>`;

  let cfg = null;               // серверийн тохиргоо: { notices: { refund, reschedule }, rev, minNoticeH, doctors, forms (асуумж, зураг авна), test }
  let problem = '';             // 'closed' = холбоос хүчингүй / горим унтраалттай, 'down' = тохиргоо ачаалагдсангүй
  let on = false;               // онлайн үзлэг сонгогдсон
  let visit = null;             // бүртгэгдсэн захиалга: { id, token, email, notices }
  let view = null;              // түүний серверээс ирсэн сүүлийн байдал
  let answer = null;            // бүртгэл амжилтгүй болсон самбарын хариу хүлээж буй promise
  let timer = 0;
  let run = 0;                  // байдал асуух ажлын дугаар: шинэ нь эхлэхэд хуучин нь зогсоно (зэрэг хоёр давталт явахгүй)
  let watchFrom = 0;            // одоогийн хаягт урилга хүлээж эхэлсэн цаг; 0 = эхлээгүй
  let heardAt = 0;              // байдлын сүүлийн хариу ирсэн мөч
  let drawnFor = '';            // баталгаажсан дэлгэцэд бичсэн цаг, эмч
  let waiting = false;          // эмнэлэг цагийг гараар баталгаажуулах горим (UB Beauty «pending_confirmation»)
  let draft = null;             // засаж буй хаяг (null = засаагүй): төлбөр орж дэлгэц солигдсон ч бичсэн нь алга болохгүй
  let draftNote = '';
  let saving = false;
  let told = null;              // «ажиллахгүй байна» мөр (дахин ачаалахад давхардахгүй)
  const kept = new Set();       // «Миний бичсэн зөв» гэж баталсан хаягууд

  /* ---------- Маягтын нэмэлт талбарууд ---------- */
  const box = node(`<div class="ub__online" role="group" aria-label="Онлайн үзлэг">
      <p><strong>Онлайн үзлэг</strong><span class="ub__tag" data-cs-test>Туршилт</span></p>
      <p data-cs-about></p>
      <button type="button" class="btn btn--outline btn--sm" data-cs-pick>Онлайн үзлэг авах</button>
      <p class="ub__hint" data-cs-test>Туршилтын горим: энэ хэсэг зөвхөн туршилтын холбоосоор орсон хүнд харагдана. Төлбөр жинхэнэ.</p>
    </div>`);
  const mailField = node(`<div class="field field--full">
      <label for="ub-email">И-мэйл</label>
      <input id="ub-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="${EMAIL_MAX}" required placeholder="neree@gmail.com" aria-describedby="ub-email-hint">
      <span class="ub__hint" id="ub-email-hint">Онлайн үзлэгийн урилга энэ хаягаар очно. Gmail (Google) хаяг байвал хамгийн амар: тэр хаягаараа нэвтэрсэн бол хүлээлгүй шууд орно.</span>
      <div class="ub__alert" data-cs-tip role="alert" hidden></div>
    </div>`);
  const terms = node(`<div class="ub__terms field--full">
      <p><strong>Төлөхөөс өмнө уншина уу</strong></p>
      <ul data-cs-notices></ul>
      <label class="ub__check"><input type="checkbox" id="ub-agree"><span>Дээрх нөхцөлийг уншиж, зөвшөөрч байна</span></label>
      <p class="ub__hint" id="ub-agree-why">Үргэлжлүүлэхийн тулд дээрх нүдийг чагтална уу.</p>
      <p class="ub__hint">Овог, нэр, и-мэйлийг урилга илгээх, үзлэгийг зохион байгуулахад л ашиглана.</p>
    </div>`);
  const email = mailField.querySelector('input');
  const tip = mailField.querySelector('[data-cs-tip]');
  const agree = terms.querySelector('input');
  const optional = form.querySelector('label[for="ub-last-name"] .ub__opt');
  const notePlaceholder = el.note.placeholder;
  /** Утасны дугаар мөр дамжин таслагдахгүй */
  const prose = (s) => esc(s).replace(/\d{4}-\d{4}/g, '<span class="ub__nowrap">$&</span>');
  const noticesHtml = (n) => `<li>${prose(n.refund)}</li><li>${prose(n.reschedule)}</li>`;
  const noticesOf = (n) => (n && typeof n.refund === 'string' && typeof n.reschedule === 'string' ? { refund: n.refund, reschedule: n.reschedule } : null);

  const ready = () => Boolean(cfg) && !problem;
  /** Серверийн тохиргоог (шинээр) уншина. @returns {Promise<''|'closed'|'down'>} '' = бэлэн */
  async function open() {
    try {
      use(await call({ action: 'config', key: h.key }));
    } catch (e) {
      problem = e.code === 'closed' ? 'closed' : 'down';
    }
    return problem;
  }
  /** @param c серверийн тохиргоо: `config`-ийн хариу, эсвэл бүх зочинд нээлттэй үед booking.js-ийн асуусан хариу */
  function use(c) {
    const n = noticesOf(c.notices);
    if (!n || typeof c.rev !== 'string') { problem = 'down'; return; }
    cfg = {
      notices: n, rev: c.rev, minNoticeH: c.minNoticeH, forms: c.forms === true, test: c.test !== false,
      doctors: Array.isArray(c.doctors) ? c.doctors.map((id) => String(id).toLowerCase()) : null,   // null = бүгд
    };
    terms.querySelector('[data-cs-notices]').innerHTML = noticesHtml(cfg.notices);
    for (const x of box.querySelectorAll('[data-cs-test]')) x.hidden = !cfg.test;
    problem = '';
  }

  /** Үйлчилгээний жагсаалт бэлэн болсны дараа: маягтын дээд талын хайрцаг */
  function mount(services) {
    const body = form.querySelector('.ub__body');
    const listed = services.find((s) => isConsultService(s.id));
    if (told) told.remove();
    if (ready() && listed) {
      if (box.isConnected || !h.started()) body.prepend(box);      // хожуу бэлэн болсон: бөглөж эхэлсэн маягтыг доош түлхэхгүй (select гаргана)
      about(listed);
      return;
    }
    if (!h.key) return;                        // ердийн зочинд: үйлчилгээг сонгоход нь л хэлнэ
    const text = problem === 'closed' ? 'Онлайн үзлэгийн туршилтын холбоос идэвхгүй байна. Админ → Онлайн үзлэг → Тохиргоо хэсгээс «Туршилт» горимыг асааж, холбоосыг шинээр хуулна уу.'
      : problem === 'down' ? 'Онлайн үзлэгийн захиалга түр ажиллахгүй байна. Хуудсаа дахин ачаална уу.'
        : cfg ? 'UB Beauty-д «Онлайн үзлэг» үйлчилгээ одоогоор онлайн захиалгад нээлттэй биш байна.' : '';
    if (text) { told = node(`<p class="ub__alert" role="status">${text}</p>`); body.prepend(told); }
  }
  function about(s) {
    box.querySelector('[data-cs-about]').innerHTML = on
      ? `Видео дуудлагаар (Google Meet)${s && Number.isFinite(s.duration_min) ? ` ${s.duration_min} минут` : ''}. Цагууд Улаанбаатарын цагаар. И-мэйл хаяг шаардлагатай${cfg.minNoticeH ? `, доод тал нь ${cfg.minNoticeH} цагийн өмнө захиална` : ''}.${cfg.forms ? ' Төлсний дараа асуумж бөглөж, арьсныхаа зургийг оруулна.' : ''} <strong>Яаралтай тусламж биш</strong> — амьсгал давчдах, нүүр, хоолой хавагнах үед 103 руу залгана уу.`
      : 'Эмчтэй видео дуудлагаар (Google Meet) уулзана. Эмнэлэгт ирэх шаардлагагүй.';
    box.querySelector('[data-cs-pick]').hidden = on;
  }

  /** Үйлчилгээ сонгогдох бүрд (booking.js onService): онлайн үзлэг бол талбаруудыг нэмж, бусдад маягтыг хуучин хэвээр нь үлдээнэ */
  function select(s) {
    const was = on;
    on = Boolean(ready() && s && isConsultService(s.id));
    if (on && !box.isConnected) form.querySelector('.ub__body').prepend(box);
    if (box.isConnected) about(s);
    el.note.placeholder = on && cfg.forms ? 'Арьсныхаа асуудлыг төлсний дараах асуумжид дэлгэрэнгүй бичнэ' : notePlaceholder;
    if (on === was) return;                    // жагсаалт дахин ачаалагдсан: бичиж буй талбарыг хөдөлгөхгүй (фокус алдагдана)
    if (on) {
      el.phone.closest('.field').after(mailField);
      el.alert.before(terms);                  // алдааны мэдэгдэл товчныхоо дээр хэвээр: өндөр нөхцөлийн цаана дэлгэцээс гарахгүй
    } else {
      mailField.remove(); terms.remove();
      el.lastName.setCustomValidity('');       // үлдээвэл бусад үйлчилгээний захиалгыг хориглоно
    }
    el.lastName.required = on;
    if (optional) optional.hidden = on;
    agreed();
  }

  /** Эмч бэлдэх хугацаа үлдэх цаг уу (бусад үйлчилгээнд үргэлж тийм) */
  const slotOk = (sid, start) => !cfg || !isConsultService(sid) || enoughNotice(start, Date.now(), cfg.minNoticeH);
  /** Урилга авах боломжтой эмч үү (үгүй бол цагийг нь зарахгүй; сервер бүртгэхдээ дахин шалгана) */
  const doctorOk = (id) => !cfg || !cfg.doctors || cfg.doctors.includes(String(id).toLowerCase());

  /* ---------- Илгээхийн өмнөх шалгалт ---------- */
  const nameProblem = (v, whose) => (cleanName(v) ? ''
    : (String(v).match(/\p{L}/gu) || []).length < 2 ? `${whose} бүтнээр бичнэ үү`
      : `${whose} үсгээр бичнэ үү — тоо, холбоос оруулахгүй, ${NAME_MAX} тэмдэгт хүртэл`);
  /** Талбаруудын алдааг тэмдэглэнэ (booking.js дараа нь reportValidity дуудна) */
  function check() {
    el.lastName.setCustomValidity(nameProblem(el.lastName.value, 'Овгоо'));
    if (el.name.checkValidity()) el.name.setCustomValidity(nameProblem(el.name.value, 'Нэрээ'));
    email.setCustomValidity(cleanEmail(email.value) ? '' : 'И-мэйл хаягаа зөв бичнэ үү (жишээ нь neree@gmail.com)');
  }
  /** «gmail.con» маягийн хаягийг НЭГ удаа лавлана; хориглохгүй. false = хариуг нь хүлээж байна */
  let tipTimer = 0;
  function showTip() {
    clearTimeout(tipTimer);
    const s = cleanEmail(email.value);
    const hint = s && !kept.has(s) ? emailHint(s) : '';
    tip.hidden = !hint;
    if (hint) {
      tip.innerHTML = `Та <strong>${esc(hint)}</strong> гэж бичих гэсэн үү?
        <div class="form__channels"><button type="button" class="btn btn--primary btn--sm" data-cs-take="${esc(hint)}">Тийм, засах</button>
        <button type="button" class="btn btn--outline btn--sm" data-cs-keep>Миний бичсэн зөв</button></div>`;
    }
    return !hint;
  }
  function confirmEmail() {
    if (showTip()) return true;
    // Утсан дээр сануулга дээд / доод талын наалттай мөрийн цаана үлдвэл «товч ажиллахгүй байна» мэт санагдана
    tip.querySelector('button').focus({ preventScroll: true });
    mailField.scrollIntoView({ block: 'center' });
    return false;
  }
  /** Илгээх агшны нэр, хаяг (шалгагдсан): хариу хүлээж байхад талбарыг өөрчилсөн ч бүртгэл захиалгатай зөрөхгүй */
  const person = () => ({ lastName: cleanName(el.lastName.value), firstName: cleanName(el.name.value), email: cleanEmail(email.value) });
  function emailRefused() {
    email.setCustomValidity('Энэ и-мэйл хаягийг хүлээн авсангүй. Хаягаа шалгана уу');
    email.reportValidity();
  }

  /* ---------- Бүртгэх (төлөхийн өмнө) ---------- */
  /** Самбар харуулж, үйлчлүүлэгчийн хариуг хүлээнэ: true = үргэлжлүүлнэ, false = болино */
  function ask(html, go) {
    el.done.innerHTML = `${html}
      <div class="form__channels ub__next">
        ${go ? `<button type="button" class="btn btn--primary btn--sm" data-cs-answer="yes">${go}</button>` : ''}
        <a class="btn btn--outline btn--sm" href="${h.tel}">${h.phone} залгах</a>
        <button type="button" class="btn btn--ghost btn--sm" data-cs-answer="no">Болих</button>
      </div>`;
    h.reveal();
    return new Promise((resolve) => { answer = resolve; });
  }
  async function start(body) {
    for (let i = 0; ; i += 1) {
      try {
        return { token: (await call(body)).token };
      } catch (e) {
        if (!AGAIN.has(e.code) || i >= START_RETRY_MS.length) return { error: e.code };
        await sleep(START_RETRY_MS[i]);
      }
    }
  }
  /** Өөр захиалга руу шилжих: өмнөхийн байдал, засаж байсан хаяг, асуулт бүгд цэвэрлэгдэнэ */
  function track(v) {
    clearTimeout(timer);
    run += 1;
    visit = v;
    view = null; draft = null; draftNote = ''; saving = false; watchFrom = 0; heardAt = 0;
  }
  /**
   * UB Beauty-д үүссэн захиалгыг манай серверт бүртгэнэ.
   * @param who илгээх агшны { phone, ...person() }
   * @param {{ rev: string, notices: object }} seen үйлчлүүлэгчийн уншиж зөвшөөрсөн нөхцөл: төлбөрийн дэлгэцэд ч ЭНЭ нь гарна
   * @returns {Promise<'ok'|'gone'|'left'>} 'ok' биш бол booking.js QR ХАРУУЛАХГҮЙ (цаг нь хугацаагаараа чөлөөлөгдөнө)
   */
  async function register(b, who, seen) {
    const body = { action: 'start', key: h.key, id: b.id, ...who, agree: true, rev: seen.rev };
    let notices = noticesOf(seen.notices) || cfg.notices;
    for (;;) {
      const r = await start(body);
      if (r.token) {
        problem = '';
        track({ id: b.id, token: r.token, email: who.email, notices });
        return 'ok';
      }
      if (r.error === 'gone') return 'gone';
      if (r.error === 'closed') problem = 'closed';      // горимыг унтраасан: дахин захиалга үүсгүүлэхгүй (booking.js consultClosed)
      // Бичиж байх хооронд эмнэлэг нөхцөлөө өөрчилсөн: ШИНЭ бичвэрийг уншуулж зөвшөөрүүлнэ
      const changed = r.error === 'reload' ? await open() : '';
      let again;
      if (r.error === 'reload' && !changed) {
        again = await ask(`<strong>Нөхцөл шинэчлэгдсэн байна. Уншаад үргэлжлүүлнэ үү.</strong><ul class="ub__notices ub__next">${noticesHtml(cfg.notices)}</ul>`, 'Уншлаа, зөвшөөрч байна');
        body.rev = cfg.rev;                              // сая харуулж, зөвшөөрүүлсэн бичвэр
        notices = cfg.notices;
      } else if (TEMPORARY.has(r.error) || changed === 'down') {
        again = await ask('<strong>Захиалгыг бүртгэж чадсангүй.</strong><p>Төлбөр төлөгдөөгүй, цаг тань түр хадгалагдаж байна. Интернэт холболтоо шалгаад «Дахин оролдох» дарна уу.</p>', 'Дахин оролдох');
      } else if (r.error === 'no_doctor') {
        await open();                                    // эмч нарын шинэ жагсаалт (booking.js startOver → onService)
        await ask('<strong>Сонгосон эмч одоогоор онлайн үзлэг авахгүй байна.</strong><p>Төлбөр төлөгдөөгүй. Өөр эмч, цаг сонгоно уу.</p>', 'Өөр эмч сонгох');
        again = false;
      } else {
        await ask('<strong>Онлайн үзлэгийг бүртгэж чадсангүй.</strong><p>Төлбөр төлөгдөөгүй. Утсаар холбогдож цагаа захиална уу.</p>', '');
        again = false;
      }
      if (!again) return 'left';
      el.done.innerHTML = '<p class="ub__hint ub__loading" role="status">Захиалгыг бүртгэж байна…</p>';
    }
  }

  /* ---------- Төлбөр, баталгаажуулалтын дэлгэц ---------- */
  const owns = (id) => Boolean(visit) && visit.id === id;
  const saved = () => (visit ? { token: visit.token, email: visit.email, notices: visit.notices } : null);
  /** Хуудас дахин ачаалагдсаны дараа (booking.js resumePayment) */
  function resume(id, s) {
    const notices = noticesOf(s && s.notices);
    if (!notices || typeof s.token !== 'string' || !cleanEmail(s.email)) return;
    track({ id, token: s.token, email: cleanEmail(s.email), notices });
  }
  /**
   * Дэлгэцийн манай хэсэг: дээр нь байдал (өөрчлөгдөхөд дэлгэц уншигч хэлнэ), доор нь хаяг засах товч / талбар. Тусдаа байгаа тул
   * хаягаа бичиж байхад төлбөр орох, урилга явах нь бичсэнийг нь арилгахгүй, харин байдал нь үргэлж шинэ харагдана.
   */
  const visitHtml = (kind) => `<div class="ub__visit" data-cs-visit="${kind}"><div data-cs-status role="status"></div><div data-cs-mail></div></div>`;
  /** QR-ийн дэлгэцэд: нөхцөл дахин, урилга очих хаяг (төлөхөөсөө өмнө алдаагаа харж засна) */
  const payHtml = () => `<ul class="ub__notices">${noticesHtml(visit.notices)}</ul>${visitHtml('pay')}`;
  function doneHtml(b, when, receipt) {
    waiting = b.status === 'pending_confirmation';
    drawnFor = `${Date.parse(b.start)} ${(b.doctor && b.doctor.name) || ''}`;
    const paid = Boolean(b.payment && b.payment.status === 'paid');
    return `<strong>${waiting ? 'Хүсэлтийг хүлээн авлаа.' : `${paid ? 'Төлбөр төлөгдөж, таны' : 'Таны'} онлайн үзлэг ${when}-д баталгаажлаа.`}</strong>
      ${visitHtml('done')}
      ${receipt}
      <p class="ub__hint">${prose(visit.notices.reschedule)}${b.sms_sent ? ' Захиалгын мэдээллийг SMS-ээр илгээлээ.' : ''}</p>
      <div class="form__channels ub__next">
        <a class="btn btn--outline btn--sm" href="${h.tel}">${h.phone} залгах</a>
        <button class="btn btn--ghost btn--sm" type="button" data-ub-new>Шинэ захиалга</button>
      </div>`;
  }

  const spot = () => el.done.querySelector('[data-cs-visit]');
  /** Эмнэлэг хаягийг админаас өөрчилсөн (бүтнээр нь мэдэхгүй — сервер далдалж өгдөг) */
  const foreign = () => Boolean(view && view.email) && view.email !== maskEmail(visit.email);
  const mailText = () => `<strong>${esc(foreign() ? view.email : visit.email)}</strong>`;
  const late = () => Date.now() - watchFrom >= FAST_FOR;
  /** Дараагийн ажил: асуумж — утсан дээр гүйлгэлгүй харагдахын тулд хамгийн эхэнд (doneHtml-д захиалгын мэдээллээс дээр). Тусдаа табд
      нээгдэнэ; буцаж ирэхэд байдал нь шинэчлэгдэнэ (доорх visibilitychange) */
  const toFill = () => Boolean(view) && view.form === 'open' && FORM.test(view.formUrl);
  const formHtml = () => (toFill() ? `<p><strong>Одоо асуумжаа бөглөнө үү.</strong> 5–10 минут орно, төгсгөлд нь арьсныхаа зургийг оруулна. Дараа бөглөх бол урилга дахь «Асуумж бөглөх» товчоор орно.</p>
          <p><a class="btn btn--primary btn--sm" href="${esc(view.formUrl)}" target="_blank" rel="noopener">Асуумж бөглөх</a></p>`
    : view && view.form === 'sent' ? '<p><strong>Асуумжийг тань хүлээн авлаа.</strong> Эмч үзлэгийн өмнө хариулт, зургийг тань үзнэ.</p>' : '');
  function statusHtml() {
    if (waiting && (!view || view.state === 'awaiting')) return `<p>Цаг баталгаажмагц онлайн үзлэгийн урилга ${mailText()} хаягаар очно.</p>`;
    // «awaiting» = төлбөрийг хөтөч түрүүлж мэдсэн, сервер хараахан уншиж амжаагүй
    if (!view || view.state === 'booked' || view.state === 'awaiting') {
      const missed = `15 минутын дотор ирэхгүй бол ${call7600} руу ажлын цагаар залгана уу.`;
      if (view && view.invite.state === 'sent' && MEET.test(view.invite.meet)) {
        return `${formHtml()}<p>Урилгыг ${mailText()} хаяг руу илгээлээ. ${SENDER} хаягаас хоёр захидал ирнэ: SkinAid-ийн урилга, Google Calendar-ийн урилга. Холбоос нь ижил. Олдохгүй бол Spam хавтсаа шалгана уу.</p>
          <p><a class="btn ${toFill() ? 'btn--outline' : 'btn--primary'} btn--sm" href="${esc(view.invite.meet)}" target="_blank" rel="noopener">Google Meet-ээр нэгдэх</a></p><p class="ub__hint">Товлосон цагаас 5 минутын өмнө энэ товчоор эсвэл урилгаараа орно уу. Урилга очсон Google хаягаараа нэвтэрсэн байгаарай.</p>`;
      }
      // Google холбоосыг хожимдуулсан: SkinAid-ийн урилга түүнийг хүлээж байна
      if (view && view.invite.state === 'sent') return `${formHtml()}<p>Google Calendar-ийн урилгыг ${mailText()} хаяг руу илгээлээ. Google Meet-ийн холбоосыг бэлдэж байна: бэлэн болмогц SkinAid-ийн урилга ижил хаягаар очно.${late() ? ` ${missed}` : ''}</p>`;
      // Төлбөргүй баталгаажсан: ажилтан шалгаж байж илгээнэ
      if (view && view.invite.state === 'held') return `<p>Онлайн үзлэгийн урилгыг эмнэлэг захиалгыг тань шалгасны дараа ${mailText()} хаягаар илгээнэ. Асуух зүйл байвал ${call7600} руу залгана уу.</p>`;
      return `${formHtml()}${late() ? `<p>Онлайн үзлэгийн урилга удахгүй ${mailText()} хаягаар очно. ${missed}</p>`
        : `<p class="ub__loading">Онлайн үзлэгийн урилгыг ${mailText()} хаяг руу илгээж байна…</p>`}`;
    }
    return view.refund ? `<p>Захиалга цуцлагдсаны дараа төлбөр орсон байна. Буцаан олголтын талаар ${call7600} утсаар холбогдоно уу.</p>`
      : `<p>Энэ онлайн үзлэг цуцлагдсан байна. ${call7600} дугаараас лавлана уу.</p>`;
  }
  const fieldHtml = () => `<div class="field">
        <label for="cs-email">Зөв и-мэйл хаяг</label>
        <input id="cs-email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="${EMAIL_MAX}" value="${esc(draft)}" aria-describedby="cs-email-note">
        <span class="ub__hint" id="cs-email-note" data-cs-note role="status"></span>
      </div>
      <div class="form__channels">
        <button type="button" class="btn btn--primary btn--sm" data-cs-save>Хадгалах</button>
        <button type="button" class="btn btn--ghost btn--sm" data-cs-cancel>Болих</button>
      </div>`;
  /** Хэсэг бүрийг зөвхөн өөрчлөгдсөн үед зурна: фокус, бичиж буй утга, дэлгэц уншигч тасалдахгүй */
  const drawn = new WeakMap();
  function put(at, key, html) {
    if (drawn.get(at) === key) return;
    drawn.set(at, key);
    at.innerHTML = html;
  }
  function paint() {
    const at = spot();
    if (!at || !visit) return;
    const status = at.dataset.csVisit === 'pay' ? `<p>Онлайн үзлэгийн урилга ${mailText()} хаягаар очно.</p>` : statusHtml();
    put(at.querySelector('[data-cs-status]'), status, status);
    const mail = at.querySelector('[data-cs-mail]');
    if (draft === null) {
      const html = !view || view.fixesLeft > 0 ? '<button type="button" class="form__retry" data-cs-edit>И-мэйл засах</button>' : '';
      put(mail, html, html);
      return;
    }
    put(mail, 'edit', fieldHtml());
    mail.querySelector('input').readOnly = saving;
    mail.querySelector('[data-cs-save]').disabled = saving;
    const note = mail.querySelector('[data-cs-note]');
    if (note.textContent !== draftNote) note.textContent = draftNote;
  }

  /* ---------- И-мэйл засах ---------- */
  function edit() {
    draft = foreign() ? '' : visit.email;
    draftNote = '';
    paint();
    const input = spot().querySelector('#cs-email');
    input.focus();
    input.select();
  }
  function closeEdit() {
    const at = spot();
    const a = document.activeElement;
    // Хадгалж байх хооронд өөр газар шилжсэн бол фокусыг булаахгүй (Safari товч дарахад фокусыг самбарт өөрт нь тавьдаг)
    const mine = at && (at.contains(a) || a === el.done || a === document.body);
    draft = null; draftNote = ''; saving = false;
    paint();
    if (mine) (at.querySelector('[data-cs-edit]') || el.done).focus({ preventScroll: true });
  }
  const say = (t) => { draftNote = t; paint(); };
  async function save() {
    if (saving || draft === null) return;
    draft = spot().querySelector('#cs-email').value;            // автоматаар бөглөсөн үед «input» ирээгүй байж болно
    const cur = visit;
    const next = cleanEmail(draft);
    if (!next) { say('И-мэйл хаягаа зөв бичнэ үү (жишээ нь neree@gmail.com).'); return; }
    const hint = kept.has(next) ? '' : emailHint(next);
    if (hint) { kept.add(next); say(`${hint} гэж бичих гэсэн үү? Бичсэн хаяг тань зөв бол «Хадгалах»-ыг дахин дарна уу.`); return; }
    if (next === visit.email && !foreign()) { closeEdit(); return; }
    saving = true;
    say('Хадгалж байна…');
    try {
      const r = await call({ action: 'fix-email', id: cur.id, token: cur.token, email: next });
      if (visit !== cur) return;
      visit.email = next;
      view = r.visit;
      h.remember();
      closeEdit();
      if (spot() && spot().dataset.csVisit === 'done') watch(true);
    } catch (e) {
      if (visit !== cur) return;
      saving = false;
      say(e.code === 'too_many' ? `Хаягийг дахин засах боломжгүй. ${h.phone} дугаарт холбогдоно уу.`
        : e.code === 'closed' ? `Энэ захиалгын хаягийг одоо засах боломжгүй. ${h.phone} дугаарт холбогдоно уу.`
          : e.code === 'bad_email' ? 'И-мэйл хаягаа зөв бичнэ үү (жишээ нь neree@gmail.com).' : 'Хадгалж чадсангүй. Дахин оролдоно уу.');
    }
  }

  /* ---------- Урилга явсныг ажиглах ---------- */
  const settled = () => Boolean(view) && (view.state === 'booked' ? view.invite.state === 'sent' && Boolean(view.invite.meet) : view.state === 'cancelled');
  /**
   * Баталгаажсан дэлгэц: серверээс байдлыг асууна (төлбөр орсон бол сервер урилгыг ЭНЭ асуултаар шууд илгээдэг).
   * @param {boolean} [again] шинэ хаягт урилга хүлээж эхэлнэ: «илгээж байна», 15 минутын тоолол дахин эхэлнэ
   */
  function watch(again) {
    clearTimeout(timer);
    if (again || !watchFrom) watchFrom = Date.now();
    const mine = run += 1;
    const cur = visit;
    const tick = async () => {
      if (document.visibilityState !== 'hidden') {
        try {
          const r = await call({ action: 'status', id: cur.id, token: cur.token });
          if (mine !== run) return;
          view = r.visit;
          heardAt = Date.now();
          if (view.state === 'cancelled' || `${view.startMs} ${view.doctor}` !== drawnFor) h.recheck();   // гарчиг, цаг, эмчийг booking.js зурдаг
        } catch (_) { /* түр алдаа — урилга серверээс ямар ч байсан явна, дараагийн асуултаар шинэчлэгдэнэ */ }
        if (mine !== run) return;
        paint();
      }
      const age = Date.now() - watchFrom;
      if (!settled() && age < WATCH_FOR) timer = setTimeout(tick, age < FAST_FOR ? FAST_MS : SLOW_MS);
    };
    paint();
    tick();
  }

  // Далд байсан таб (үйлчлүүлэгч шуудангаа шалгаад, асуумжаа бөглөөд буцаж ирсэн): хуучирсан байдлыг үлдээхгүй. Урилга нь очсон ч удсан бол
  // дахин асууна: энэ хооронд эмнэлэг хаягийг зассан, Meet холбоос нь солигдсон байж болно
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' || !visit || !spot() || spot().dataset.csVisit !== 'done') return;
    if (!settled() || toFill() || Date.now() - heardAt > STALE_MS) watch();
  });

  /** Шинэ захиалга эхлэх: өмнөх захиалгыг мартаж, чагтыг арилгана (зөвшөөрөл захиалга бүрд тусдаа) */
  function leave() {
    track(null);
    agree.checked = false;
    agreed();
  }
  /** Чагтлаагүй бол илгээх товч идэвхгүй (booking.js syncSubmit); шалтгааныг нь дэлгэц уншигчид ч хэлнэ */
  function agreed() {
    terms.querySelector('#ub-agree-why').hidden = agree.checked;
    if (on && !agree.checked) el.submit.setAttribute('aria-describedby', 'ub-agree-why');
    else el.submit.removeAttribute('aria-describedby');
    h.sync();
  }

  /* ---------- Үйлдэл ---------- */
  email.addEventListener('input', () => { clearTimeout(tipTimer); email.setCustomValidity(''); tip.hidden = true; });
  // Талбараас гарах мөч = дараагийн зүйлийг (чагт, товч) дарж буй мөч: сануулга тэр дор нь гарч хуудсыг хөдөлгөвөл даралт алдагдана
  email.addEventListener('change', () => { clearTimeout(tipTimer); tipTimer = setTimeout(showTip, TIP_MS); });
  el.lastName.addEventListener('input', () => el.lastName.setCustomValidity(''));
  agree.addEventListener('change', agreed);
  form.addEventListener('input', (e) => { if (e.target.id === 'cs-email') draft = e.target.value; });
  form.addEventListener('keydown', (e) => {
    // Засах талбарт Enter = «Хадгалах» (маягтыг дахин илгээхгүй)
    if (e.key === 'Enter' && e.target.id === 'cs-email') { e.preventDefault(); save(); }
  });
  form.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const has = (k) => k in t.dataset;
    if (has('csPick')) { h.pick(CONSULT_SERVICE_ID); el.service.focus({ preventScroll: true }); return; }
    if (has('csTake')) { email.value = t.dataset.csTake; tip.hidden = true; email.focus(); return; }
    if (has('csKeep')) { kept.add(cleanEmail(email.value)); tip.hidden = true; email.focus(); return; }
    if (has('csAnswer') && answer) { const done = answer; answer = null; done(t.dataset.csAnswer === 'yes'); return; }
    if (has('csEdit')) { edit(); return; }
    if (has('csSave')) { save(); return; }
    if (has('csCancel')) closeEdit();
  });

  return {
    open, mount, select, slotOk, doctorOk, check, confirmEmail, person, emailRefused, register, owns, saved, resume, payHtml, doneHtml, paint, watch, leave, ready,
    use, on: () => on, agreed: () => agree.checked, seen: () => ({ rev: cfg.rev, notices: cfg.notices }), shut: () => problem === 'closed',
  };
}
