/**
 * «Онлайн үзлэг» — УРИЛГЫН ЗАХИДАЛ: төлбөр баталгаажмагц үйлчлүүлэгч, эмч хоёрт илгээх хаягаас тусдаа очно (runner.js, mailer.js).
 * Цэвэр функц. Google Calendar-ийн урилгын хэлбэрийг өөрчлөх боломжгүй тул тэр нь үзлэгийг календарьт оруулах, өөрөө шинэчлэх, цуцлах
 * үүрэгтэй хэвээр (texts.js inviteDescription), уншихад зориулсан урилга нь энэ.
 *
 * Загвар = эзэмшигчийн 2026-12-27-нд сонгосон «зураггүй» хувилбар: дээр нь лого, нимгэн зураас, гарчиг, цаг том тоогоор. Дүрэм:
 *   · Агуулгыг НЭГ удаа (`content`) бүрдүүлж, HTML ба энгийн текст хоёр хувилбарт ижил гаргана.
 *   · Утас эхэнд: мэдээ нь 390 цэгийн дэлгэцийн эхний нүүрэнд цаг, эмч, «нэгдэх» товчтойгоо багтана; 600-аас өргөн үед томорно.
 *   · Хүснэгт + inline style, гадны фонт, зураг, скриптгүй (Gmail, Outlook бусдыг нь хасдаг). Лого захидлынхаа дотор явна (mail-logo.js).
 *   · Өнгөний ялгарал ≥ 4.5 (WCAG AA), дарах зүйлс ≥ 44 цэг өндөр.
 *   · Өвчин, зовиурын мэдээлэл, утасны дугаар ХЭЗЭЭ Ч орохгүй. Гаднаас ирсэн утга бүр `esc`-ээр орно.
 * Эмнэлгийн агуулгатай мөр (яаралтай шинж тэмдэг) нь ТӨСӨЛ — эмч хянаж батална.
 */
import { MAIL_LOGO } from './mail-logo.js';
import { CLINIC_PHONE, CLINIC_SITE, CONSULT_SENDER_NAME, NOTICE_REFUND, NOTICE_RESCHEDULE, oneLine, whenLabels } from './texts.js';

const TEL = `tel:+976${CLINIC_PHONE.replace(/\D/g, '')}`;
const MEET_TEXT = 'Google Meet видео дуудлага.';
/** Захидлын хувилбар: шинэ · цаг нь өөрчлөгдсөн · эмч нь өөрчлөгдсөн · бусад нь (холбоос) өөрчлөгдсөн · админ дахин илгээсэн */
export const MAIL_KINDS = Object.freeze(['new', 'moved', 'doctor', 'updated', 'again']);

const link = (u) => {
  if (!/^https:\/\/[^\s<>"'\\]+$/.test(String(u))) throw new TypeError('consult: буруу холбоос');
  return String(u);
};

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

  const by = {
    new: doctor
      ? { title: 'Онлайн үзлэг товлогдлоо', lead: paid ? 'Үйлчлүүлэгч төлбөрөө төлж, цагаа баталгаажуулсан.' : 'Үйлчлүүлэгчийн цаг баталгаажсан.' }
      : { title: 'Онлайн үзлэгийн урилга', lead: `${paid ? 'Төлбөр' : 'Цаг'} тань баталгаажлаа. Таныг онлайн үзлэгт урьж байна.` },
    moved: {
      title: 'Цаг өөрчлөгдлөө',
      lead: `${doctor ? 'Онлайн' : 'Таны онлайн'} үзлэг шинэ цагт шилжлээ.${!doctor && v.newDoctor ? ' Эмч мөн өөрчлөгдсөн.' : ''} Өмнөх цаг хүчингүй болсон.`,
    },
    doctor: { title: 'Эмч өөрчлөгдлөө', lead: `Таны онлайн үзлэгийг ${doctorName ? `${doctorName} эмч` : 'өөр эмч'} хийнэ. Цаг хэвээр байна.` },
    updated: { title: 'Шинэчилсэн урилга', lead: 'Урилга шинэчлэгдлээ. Өмнөх захидлын оронд энэ урилгыг ашиглана уу.' },
    again: { title: 'Онлайн үзлэгийн урилга', lead: 'Урилгыг танд дахин илгээж байна. Өмнөх захидалд өөр цаг байвал энэ цагийг баримтална уу.' },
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
    join: `${MEET_TEXT} 5 минутын өмнө орно уу.`,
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
        'Гэрэлтэй, нам гүм, ганцаараа байх өрөө сонгоорой.',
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
    m.hello, m.lead, '',
    ...(m.old ? [`Өмнөх цаг (хүчингүй): ${m.old}`] : []),
    `${m.old ? 'Шинэ цаг' : 'Товлосон цаг'}: ${m.day}, ${m.weekday}, ${m.range[0]} (${m.range[1]}, Улаанбаатарын цагаар)`,
    m.who, '',
    m.join, m.meet, `Орж чадахгүй бол: ${CLINIC_PHONE}`, '',
    ...(m.form ? [m.form.title, m.form.text, m.form.link, ''] : []),
    m.how.title, ...m.how.steps.map((s, i) => `${i + 1}. ${s}`), m.calendar, '',
    ...m.care.flatMap((c) => [c.title, ...c.lines.map((l) => `• ${l}`), '']),
    `${CONSULT_SENDER_NAME} · ${CLINIC_PHONE} · ${CLINIC_SITE}`,
    m.foot,
  ].join('\n');
}

/* ---------- HTML ---------- */
const C = {
  page: '#efebf4', card: '#ffffff', cream: '#fbf7f1', ink: '#241a30', text: '#4a4356', muted: '#665e72', brand: '#654186', deep: '#4a2f70', line: '#e6deef', onBrand: '#efe6f7', gold: '#f3e3c3',
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Мөр дундуур таслагдахгүй хэсэг */
const whole = (s) => `<span style="white-space:nowrap">${esc(s)}</span>`;
/** Урт бичвэр: «1-ээс», «7600-0505» зураасаараа, сүүлчийн хоёр үг хоорондоо таслагдахгүй (ганц үг шинэ мөрөнд үлдэхгүй) */
const prose = (s) => esc(s).replace(/\d+-[\p{L}\d]+/gu, '<span style="white-space:nowrap">$&</span>').replace(/ ([^\s<>]+)$/u, '&nbsp;$1');

const p = (s, style = '') => `<p style="margin:0 0 12px;font-size:16px;line-height:1.55;color:${C.text};${style}">${prose(s)}</p>`;
const h2 = (s) => `<h2 style="margin:0 0 12px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:${C.ink}">${prose(s)}</h2>`;
const row = (inner, { bg = C.card, pad, style = '' }) => `<tr><td class="px" bgcolor="${bg}" style="background:${bg};padding:${pad};word-break:break-word;${style}">${inner}</td></tr>`;
const button = (href, label, { bg, fg, line = '' }) => {
  const pad = line ? 14 : 16;
  return `<table ${TABLE}><tr><td align="center" bgcolor="${bg}" style="border-radius:10px;background:${bg};${line ? `border:2px solid ${line};` : ''}mso-padding-alt:${pad}px 12px"><a href="${esc(href)}" target="_blank" style="display:block;padding:${pad}px 12px;font-family:${FONT};font-size:17px;line-height:1.3;font-weight:700;color:${fg};text-decoration:none;border-radius:10px">${esc(label)}&nbsp; →</a></td></tr></table>`;
};
const step = (s, i) => {
  const cell = `border-top:1px solid ${C.line};padding:12px 0;`;
  return `<tr><td width="34" valign="top" style="${cell}font-size:16px;line-height:1.5;font-weight:700;color:${C.brand}">${i + 1}</td><td valign="top" style="${cell}font-size:16px;line-height:1.5;color:${C.text}">${prose(s)}</td></tr>`;
};

function toHtml(m) {
  const mark = m.mark ? row(`<p style="margin:0;font-size:14px;line-height:1.45;font-weight:700;color:${C.ink}">${prose(m.mark)}</p>`, { bg: C.gold, pad: '12px 22px', style: 'border-radius:14px 14px 0 0;' }) : '';
  const phone = (style) => `<a href="${TEL}" style="text-decoration:none;white-space:nowrap;${style}">${CLINIC_PHONE}</a>`;

  const head = row(`<table ${TABLE}><tr>
<td valign="middle" style="padding:0 0 13px;font-size:20px;line-height:42px;font-weight:700;letter-spacing:1px;color:${C.brand}"><img src="cid:${MAIL_LOGO.cid}" width="${MAIL_LOGO.width}" height="${MAIL_LOGO.height}" alt="${MAIL_LOGO.alt}" style="display:block;width:${MAIL_LOGO.width}px;height:${MAIL_LOGO.height}px;border:0"></td>
<td valign="middle" align="right" style="padding:0 0 13px;font-size:15px;line-height:20px;font-weight:700">${phone(`display:inline-block;padding:12px 0 12px 14px;color:${C.ink}`)}</td>
</tr><tr><td colspan="2" style="border-top:1px solid ${C.brand};border-bottom:1px solid ${C.brand};padding:13px 0 15px"><h1 class="h1" style="margin:0;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-.6px;color:${C.ink}">${esc(m.title)}</h1></td></tr></table>`,
  { bg: C.cream, pad: '20px 22px 0', style: m.mark ? '' : 'border-radius:14px 14px 0 0;' });

  const old = m.old ? `<p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:${C.muted}">Өмнөх цаг: <s style="text-decoration:line-through">${whole(m.old)}</s></p>` : '';
  const when = row(`<p style="margin:0 0 3px;font-size:16px;line-height:1.55;font-weight:700;color:${C.ink}">${prose(m.hello)}</p>
${p(m.lead, 'margin-bottom:20px;')}
${old}<p style="margin:0 0 5px;font-size:12px;line-height:1.4;font-weight:700;letter-spacing:1.2px;color:${C.deep}">${m.label}</p>
<div style="font-size:0;line-height:0"><div class="time" style="display:inline-block;vertical-align:middle;margin:0 18px 4px 0;font-size:56px;line-height:1.05;font-weight:700;letter-spacing:-2px;white-space:nowrap;color:${C.brand}">${m.time}</div><div class="day" style="display:inline-block;vertical-align:middle;margin:0 0 4px;font-size:19px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:${C.ink}">${whole(m.day)}<br>${whole(m.weekday)}</div></div>
<p style="margin:6px 0 0;font-size:14px;line-height:1.5;color:${C.muted}">${whole(m.range[0])} (${whole(m.range[1])}), Улаанбаатарын&nbsp;цагаар</p>`, { bg: C.cream, pad: '18px 22px 24px' });

  const small = `font-size:15px;line-height:1.5;color:${C.onBrand}`;
  const onBrand = 'display:inline-block;padding:11px 0;color:#ffffff;text-decoration:underline';
  const join = row(`<p style="margin:0 0 4px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:#ffffff">${prose(m.who)}</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:${C.onBrand}">${prose(m.join).replace('5 минутын', whole('5 минутын'))}</p>
${button(m.meet, 'Google Meet-ээр нэгдэх', { bg: '#ffffff', fg: C.deep })}
<p style="margin:7px 0 0;${small}">Холбоос: <a href="${esc(m.meet)}" target="_blank" style="${onBrand}">${esc(m.meet.replace(/^https:\/\//, ''))}</a></p>
<p style="margin:0;${small}">Орж чадахгүй бол: ${phone(onBrand)}</p>`, { bg: C.brand, pad: '24px 22px 14px' });

  const form = m.form ? row(`${h2(m.form.title)}${p(m.form.text, 'margin-bottom:18px;')}${button(m.form.link, m.form.button, { bg: C.card, fg: C.brand, line: C.brand })}`, { pad: '28px 22px 30px' }) : '';
  const how = row(`${h2(m.how.title)}<table ${TABLE}>${m.how.steps.map(step).join('')}<tr><td colspan="2" style="border-top:1px solid ${C.line};padding:12px 0 0;font-size:14px;line-height:1.5;color:${C.muted}">${prose(m.calendar)}</td></tr></table>`,
    { pad: '26px 22px 24px', style: form ? `border-top:1px solid ${C.line};` : '' });
  const care = m.care.length ? row(m.care.map((c, i) => `<h2 style="margin:${i ? '20px' : '0'} 0 6px;font-size:16px;line-height:1.4;font-weight:700;color:${C.ink}">${prose(c.title)}</h2>${c.lines.map((l) => p(l, 'font-size:15px;margin-bottom:8px;').replace(/\b103\b/, `<b style="color:${C.ink}">103</b>`)).join('')}`).join(''), { bg: C.cream, pad: '24px 22px 16px' }) : '';
  const foot = row(`<table ${TABLE}><tr><td style="font-size:15px;line-height:20px;font-weight:700">${phone(`display:inline-block;padding:12px 14px 12px 0;color:${C.brand}`)}</td><td align="right" style="font-size:15px;line-height:20px;font-weight:700"><a href="https://${CLINIC_SITE}/" target="_blank" style="display:inline-block;padding:12px 0 12px 14px;color:${C.brand};text-decoration:none">${CLINIC_SITE}</a></td></tr></table>
<p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:${C.muted}"><b style="color:${C.text}">${esc(CONSULT_SENDER_NAME)}.</b> ${prose(m.foot)}</p>`, { pad: '12px 22px 22px', style: `border-radius:0 0 14px 14px;${care ? '' : `border-top:1px solid ${C.line};`}` });

  return `<!DOCTYPE html>
<html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(m.subject)}</title>
<style>a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}@media (max-width:340px){.px{padding-left:12px!important;padding-right:12px!important}.out{padding-left:3px!important;padding-right:3px!important}}@media (min-width:390px){.h1{font-size:27px!important}}@media (min-width:600px){.px{padding-left:40px!important;padding-right:40px!important}.out{padding:26px 16px 36px!important}.h1{font-size:34px!important;letter-spacing:-.8px!important}.time{font-size:72px!important;letter-spacing:-3px!important;margin-right:24px!important}.day{font-size:21px!important}}</style>
<!--[if mso]><style>table,td,div,p,a,h1,h2{font-family:'Segoe UI',Arial,sans-serif!important}</style><![endif]--></head>
<body style="margin:0;padding:0;background:${C.page}"><div lang="mn">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page}">${esc(m.pre)}</div>
<table ${TABLE} bgcolor="${C.page}" style="background:${C.page}"><tr><td class="out" align="center" style="padding:10px 8px 22px;font-family:${FONT}">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${TABLE} style="max-width:600px;margin:0 auto;text-align:left">${mark}${head}${when}${join}${form}${how}${care}${foot}</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></div></body></html>`;
}

/**
 * @param {Parameters<typeof content>[0]} v
 * @returns {{ subject: string, text: string, html: string, images: object[] }} mailer.send-д шууд дамжуулна
 */
export function inviteMail(v) {
  const m = content(v);
  return { subject: m.subject, text: toText(m), html: toHtml(m), images: [MAIL_LOGO] };
}

/** Админд хөтчөөр харуулах хувилбар: дотоод зураг (`cid:`) нь зөвхөн захидалд ажилладаг тул бичвэрт нь шигтгэнэ */
export const previewHtml = (mail) => mail.images.reduce((html, i) => html.replaceAll(`cid:${i.cid}`, `data:${i.type};base64,${i.base64}`), mail.html);
