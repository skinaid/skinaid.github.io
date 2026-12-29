/**
 * «Онлайн үзлэг» — УРИЛГЫН ЗАХИДАЛ: төлбөр баталгаажмагц үйлчлүүлэгч, эмч хоёрт илгээх хаягаас тусдаа очно (runner.js, mailer.js).
 * Цэвэр функц. Google Calendar-ийн урилгын хэлбэрийг өөрчлөх боломжгүй тул тэр нь үзлэгийг календарьт оруулах, өөрөө шинэчлэх, цуцлах
 * үүрэгтэй хэвээр (texts.js inviteDescription), уншихад зориулсан урилга нь энэ.
 *
 * Загвар = эзэмшигчийн сонгосон «зураггүй» хувилбар (2026-12-27): дээр нь лого, нимгэн зураас, гарчиг, цаг том тоогоор. 2026-12-28:
 * том дэлгэцэнд ӨРГӨН (1080 цэг хүртэл), суурь нь ЦАГААН — шаргал өнгө хэрэглэхгүй; толгой, хөлд нь утасны дугаар ТАВИХГҮЙ (дугаар зөвхөн
 * «Орж чадахгүй бол», цаг өөрчлөх мөрөнд). Дүрэм:
 *   · Агуулгыг НЭГ удаа (`content`) бүрдүүлж, HTML ба энгийн текст хоёр хувилбарт ижил гаргана.
 *   · Утас эхэнд: мэдээ нь 390 цэгийн дэлгэцийн эхний нүүрэнд цаг, эмч, «нэгдэх» товчтойгоо багтана; том дэлгэцийн хэмжээ нь STYLE-д.
 *   · Хүснэгт + inline style, гадны фонт, зураг, скриптгүй (Gmail, Outlook бусдыг нь хасдаг). Лого захидлынхаа дотор явна (mail-logo.js).
 *     Нийтлэг хэсэг = mail-parts.js.
 *   · Өнгөний ялгарал ≥ 4.5 (WCAG AA), дарах зүйлс ≥ 44 цэг өндөр.
 *   · Өвчин, зовиурын мэдээлэл, үйлчлүүлэгчийн утасны дугаар ХЭЗЭЭ Ч орохгүй. Гаднаас ирсэн утга бүр `esc`-ээр орно.
 * Эмнэлгийн агуулгатай мөр (яаралтай шинж тэмдэг) нь ТӨСӨЛ — эмч хянаж батална.
 */
import {
  button, C, esc, footRow, frame, h2, headRow, letter, lines, link, markRow, p, pair, prose, row, step, TABLE, TEL, timeBlock, whole,
} from './mail-parts.js';
import { CLINIC_PHONE, CLINIC_SITE, CONSULT_SENDER_NAME, NOTICE_REFUND, NOTICE_RESCHEDULE, oneLine, whenLabels } from './texts.js';

const MEET_TEXT = 'Google Meet видео дуудлага.';
/** Захидлын хувилбар: шинэ · цаг нь өөрчлөгдсөн · эмч нь өөрчлөгдсөн · бусад нь (холбоос) өөрчлөгдсөн · админ дахин илгээсэн */
export const MAIL_KINDS = Object.freeze(['new', 'moved', 'doctor', 'updated', 'again']);

/**
 * @param {{ to: 'customer'|'doctor', kind?: string, lastName?: string, firstName?: string, doctorName?: string, startMs: number, endMs: number,
 *   meet: string, paid?: boolean, was?: number, newDoctor?: boolean, form?: string, notices?: { refund: string, reschedule: string }, test?: boolean }} v
 *   was       = «moved»: өмнөх захидалд байсан эхлэх цаг (0 = тодорхойгүй)
 *   newDoctor = «moved»: цагтай хамт эмч нь мөн өөрчлөгдсөн
 *   form      = асуумжийн холбоос — асуумж бэлэн болтол өгөхгүй (хэсэг нь гарахгүй)
 *   notices   = үйлчлүүлэгчийн чагталсан бичвэр (өгөөгүй бол анхны утга)
 */
function content(v) {
  const w = whenLabels(v.startMs, v.endMs);
  const dayOf = (label) => { const [, m, d] = label.date.split('-').map(Number); return `${m}-р сарын ${d}`; };
  const day = dayOf(w);
  const doctor = v.to === 'doctor';
  const kind = MAIL_KINDS.includes(v.kind) ? v.kind : 'new';
  const customer = oneLine(`${v.lastName ?? ''} ${v.firstName ?? ''}`);
  const first = oneLine(v.firstName, 60) || oneLine(v.lastName, 60);
  const doctorName = oneLine(v.doctorName, 80);
  const paid = v.paid !== false;

  // lead = өгүүлбэрүүд: захидалд тус бүр шинэ мөрөнд
  const by = {
    new: doctor
      ? { title: 'Онлайн үзлэг товлогдлоо', lead: [paid ? 'Үйлчлүүлэгч төлбөрөө төлж, цагаа баталгаажуулсан.' : 'Үйлчлүүлэгчийн цаг баталгаажсан.'] }
      : { title: 'Онлайн үзлэгийн урилга', lead: [`${paid ? 'Төлбөр' : 'Цаг'} тань баталгаажлаа.`, 'Таныг онлайн үзлэгт урьж байна.'] },
    moved: {
      title: 'Цаг өөрчлөгдлөө',
      lead: [`${doctor ? 'Онлайн' : 'Таны онлайн'} үзлэг шинэ цагт шилжлээ.`, ...(!doctor && v.newDoctor ? ['Эмч мөн өөрчлөгдсөн.'] : []), 'Өмнөх цаг хүчингүй болсон.'],
    },
    doctor: { title: 'Эмч өөрчлөгдлөө', lead: [`Таны онлайн үзлэгийг ${doctorName ? `${doctorName} эмч` : 'өөр эмч'} хийнэ.`, 'Цаг хэвээр байна.'] },
    updated: { title: 'Шинэчилсэн урилга', lead: ['Урилга шинэчлэгдлээ.', 'Өмнөх захидлын оронд энэ урилгыг ашиглана уу.'] },
    again: { title: 'Онлайн үзлэгийн урилга', lead: ['Урилгыг танд дахин илгээж байна.', 'Өмнөх захидалд өөр цаг байвал энэ цагийг баримтална уу.'] },
  }[kind];
  const old = kind === 'moved' && v.was > 0 ? whenLabels(v.was, v.was + 1) : null;
  const who = doctor ? (customer ? `Үйлчлүүлэгч: ${customer}` : 'Үйлчлүүлэгчийн онлайн үзлэг') : (doctorName ? `Эмч ${doctorName}` : 'Арьсны эмчийн үзлэг');

  return {
    mark: v.test ? 'ТУРШИЛТЫН УРИЛГА. Жинхэнэ үзлэг биш, нэр, цаг нь жишээ.' : '',
    // Утасны захидлын жагсаалтад гарчиг, эхний мөрийн ~36 тэмдэгт л харагдана: юу болсон, өдөр, цаг нь (шинэ цаг!) тэрэнд багтана
    subject: `${v.test ? 'ТУРШИЛТ: ' : ''}${by.title}: ${day}, ${w.from}`,
    pre: `${kind === 'moved' ? 'Шинэ цаг: ' : ''}${w.weekday} гараг, ${w.from}–${w.to}. ${kind === 'moved' ? 'Өмнөх цаг хүчингүй. ' : ''}${who}. ${MEET_TEXT}`,
    title: by.title,
    hello: `Сайн байна уу${doctor ? (doctorName ? `, ${doctorName} эмч ээ` : '') : (first ? `, ${first}` : '')}?`,
    lead: by.lead,
    old: old ? `${dayOf(old)}, ${old.weekday} ${old.from}` : '',
    label: kind === 'moved' ? 'ШИНЭ ЦАГ' : 'ТОВЛОСОН ЦАГ',
    time: w.from,
    day,
    weekday: `${w.weekday} гараг`,
    range: [`${w.from}–${w.to}`, `${Math.round((v.endMs - v.startMs) / 60_000)} минут`],
    who,
    join: [MEET_TEXT, '5 минутын өмнө орно уу.'],
    meet: link(v.meet),
    form: !doctor && v.form ? {
      title: 'Үзлэгийн өмнө асуумжаа бөглөөрэй', text: 'Арьсныхаа тод зургийг хамт оруулна уу. 5–10 минут болно. Эмч үзлэгээс өмнө танилцана.', button: 'Асуумж бөглөх', link: link(v.form),
    } : null,
    how: doctor ? {
      title: 'Анхаарах зүйл',
      steps: [
        'Энэ захидал ирсэн Google хаягаараа нэвтэрч орно уу.',
        // Амьд туршилт (2026-12-27): орох хүсэлтийг уригдсан зочин (эмч) хардаггүй, зөвхөн зохион байгуулагч оруулна
        `Үйлчлүүлэгч орж ирэхгүй бол ${CLINIC_PHONE} руу мэдэгдэнэ үү. Өөр хаягаар нэвтэрсэн бол гадна хүлээж байж болно, энэ нь танд харагдахгүй.`,
        ...(v.form ? ['Үйлчлүүлэгч асуумжаа бөглөхөд танд тусад нь мэдэгдэнэ.'] : []),
        'Цаг өөрчлөгдөх, цуцлагдах үед шинэ мэдэгдэл өөрөө очно.',
      ],
    } : {
      title: 'Хэрхэн орох вэ?',
      steps: [
        'Энэ захидал ирсэн Google хаягаараа нэвтэрч орно уу. Өөр хаягаар эсвэл нэвтрэлгүй орвол зөвшөөрөл хүлээж магадгүй.',
        'Камер, микрофон нь ажилладаг утас эсвэл компьютер, тогтвортой интернэт бэлдээрэй.',
        'Гэрэлтэй, нам гүм, бусад хүн саад болохгүй өрөө сонгоорой.',
      ],
    },
    calendar: kind === 'again' ? 'Google Calendar-ийн урилгыг өмнө нь илгээсэн, холбоос нь ижил.' : 'Google Calendar-ийн урилга тусдаа очно, холбоос нь ижил.',
    care: doctor ? [] : [
      { title: 'Цаг өөрчлөх, төлбөр', lines: [oneLine(v.notices?.reschedule, 500) || NOTICE_RESCHEDULE, oneLine(v.notices?.refund, 500) || NOTICE_REFUND] },
      {
        title: 'Анхаарах зүйл',
        lines: [
          'Онлайн үзлэг нь яаралтай тусламж биш. Амьсгал давчдах, нүүр, уруул, хоолой хавагнах, өндөр халуурах зэрэг яаралтай үед 103 руу залгана уу.',
          'Эмч шаардлагатай гэж үзвэл эмнэлэгт биечлэн үзүүлэхийг зөвлөж болно.',
          'Үзлэгийн дуу, дүрсийг хоёр тал зөвшөөрөлгүйгээр бичихгүй.',
        ],
      },
    ],
    foot: 'Энэ урилга зөвхөн танд зориулагдсан. Холбоосыг бусдад бүү дамжуулаарай.',
  };
}

/* ---------- Энгийн текст ---------- */
function toText(m) {
  return [
    ...(m.mark ? [m.mark, ''] : []),
    m.title, '',
    m.hello, m.lead.join(' '), '',
    ...(m.old ? [`Өмнөх цаг (хүчингүй): ${m.old}`] : []),
    `${m.old ? 'Шинэ цаг' : 'Товлосон цаг'}: ${m.day}, ${m.weekday}, ${m.range[0]} (${m.range[1]}, Улаанбаатарын цагаар)`,
    m.who, '',
    m.join.join(' '), m.meet, `Орж чадахгүй бол: ${CLINIC_PHONE}`, '',
    ...(m.form ? [m.form.title, m.form.text, m.form.link, ''] : []),
    m.how.title, ...m.how.steps.map((s, i) => `${i + 1}. ${s}`), m.calendar, '',
    ...m.care.flatMap((c) => [c.title, ...c.lines.map((l) => `• ${l}`), '']),
    `${CONSULT_SENDER_NAME} · ${CLINIC_SITE}`,
    m.foot,
  ].join('\n');
}

/* ---------- HTML ---------- */
function toHtml(m) {
  const old = m.old ? `<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:${C.muted}">Өмнөх цаг: <s style="text-decoration:line-through">${whole(m.old)}</s></p>` : '';
  const when = row(pair(`<p class="hello" style="margin:0 0 3px;font-size:16px;line-height:1.55;font-weight:700;color:${C.ink}">${prose(m.hello)}</p>
<p style="margin:0;font-size:16px;line-height:1.55;color:${C.text}">${lines(m.lead)}</p>`,
  `${old}${timeBlock(m)}`, '20px'), { pad: '18px 22px 24px', cls: ' air' });

  const small = `font-size:15px;line-height:1.5;color:${C.onBrand}`;
  const onBrand = 'display:inline-block;padding:11px 0;color:#ffffff;text-decoration:underline';
  const join = row(pair(`<p style="margin:0 0 4px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:#ffffff">${prose(m.who)}</p>
<p style="margin:0;font-size:16px;line-height:1.5;color:${C.onBrand}">${lines(m.join)}</p>`,
  `${button(m.meet, 'Google Meet-ээр нэгдэх', { bg: '#ffffff', fg: C.deep })}
<p style="margin:7px 0 0;${small}">Холбоос: <a href="${esc(m.meet)}" target="_blank" class="tap" style="${onBrand}">${esc(m.meet.replace(/^https:\/\//, ''))}</a></p>
<p style="margin:0;${small}">Орж чадахгүй бол: <a href="${TEL}" class="tap" style="white-space:nowrap;${onBrand}">${CLINIC_PHONE}</a></p>`, '16px'), { bg: C.brand, pad: '24px 22px 14px', cls: ' air' });

  const form = m.form ? row(pair(`${h2(m.form.title)}${p(m.form.text, 'margin:0;')}`, button(m.form.link, m.form.button, { bg: C.card, fg: C.brand, line: C.brand }), '18px'), { pad: '28px 22px 30px', cls: ' air' }) : '';
  const how = `${h2(m.how.title)}<table ${TABLE}>${m.how.steps.map(step).join('')}<tr><td colspan="2" style="border-top:1px solid ${C.line};padding:12px 0 0;font-size:14px;line-height:1.5;color:${C.muted}">${prose(m.calendar)}</td></tr></table>`;
  const care = m.care.map((c, i) => `<h2 class="h2" style="margin:${i ? '20px' : '0'} 0 6px;font-size:16px;line-height:1.4;font-weight:700;color:${C.ink}">${prose(c.title)}</h2>${c.lines.map((l) => p(l, 'font-size:15px;margin-bottom:8px;').replace(/\b103\b/, `<b style="color:${C.ink}">103</b>`)).join('')}`).join('');
  const info = row(care ? pair(how, care, '30px') : how, { pad: '26px 22px 20px', style: form ? `border-top:1px solid ${C.line};` : '', cls: ' air' });
  return frame(m.subject, m.pre, [markRow(m.mark), headRow(m.title, m.mark), when, join, form, info, footRow(m.foot)]);
}

/**
 * @param {Parameters<typeof content>[0]} v
 * @returns {{ subject: string, text: string, html: string, images: object[] }} mailer.send-д шууд дамжуулна
 */
export function inviteMail(v) {
  const m = content(v);
  return letter(m.subject, toText(m), toHtml(m));
}
