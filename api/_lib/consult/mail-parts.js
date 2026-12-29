/**
 * «Онлайн үзлэг» — захидлын НИЙТЛЭГ хэсгүүд (цэвэр функц): өнгө, фонт, лого, толгой, хөл, товч, хүснэгтийн мөр. Урилга
 * (invite-mail.js) ба богино мэдэгдэл, сануулга (notice-mail.js) ижил харагдана. Загварын дүрэм = invite-mail.js-ийн толгойд.
 */
import { MAIL_LOGO } from './mail-logo.js';
import { CLINIC_PHONE, CLINIC_SITE, CONSULT_SENDER_NAME } from './texts.js';

export const TEL = `tel:+976${CLINIC_PHONE.replace(/\D/g, '')}`;

/** Захидалд орох холбоос: зөвхөн https */
export const link = (u) => {
  if (!/^https:\/\/[^\s<>"'\\]+$/.test(String(u))) throw new TypeError('consult: буруу холбоос');
  return String(u);
};

export const C = {
  page: '#efebf4', card: '#ffffff', ink: '#241a30', text: '#4a4356', muted: '#665e72', brand: '#654186', deep: '#4a2f70', line: '#e6deef', onBrand: '#efe6f7', mark: '#ddd0ea',
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif";
export const TABLE = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Мөр дундуур таслагдахгүй хэсэг */
export const whole = (s) => `<span style="white-space:nowrap">${esc(s)}</span>`;
/** Урт бичвэр: «1-ээс», «7600-0505» зураасаараа, сүүлчийн хоёр үг хоорондоо таслагдахгүй (ганц үг шинэ мөрөнд үлдэхгүй) */
export const prose = (s) => esc(s).replace(/\d+-[\p{L}\d]+/gu, '<span style="white-space:nowrap">$&</span>').replace(/ ([^\s<>]+)$/u, '&nbsp;$1');
/** Өгүүлбэр бүр шинэ мөрөнд */
export const lines = (list) => list.map(prose).join('<br>');

export const p = (s, style = '') => `<p style="margin:0 0 12px;font-size:16px;line-height:1.55;color:${C.text};${style}">${prose(s)}</p>`;
export const h2 = (s) => `<h2 class="h2" style="margin:0 0 12px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:${C.ink}">${prose(s)}</h2>`;
export const row = (inner, { bg = C.card, pad, style = '', cls = '' }) => `<tr><td class="px${cls}" bgcolor="${bg}" style="background:${bg};padding:${pad};word-break:break-word;${style}">${inner}</td></tr>`;
export const button = (href, label, { bg, fg, line = '' }) => {
  const pad = line ? 14 : 16;
  return `<table ${TABLE}><tr><td align="center" bgcolor="${bg}" style="border-radius:10px;background:${bg};${line ? `border:2px solid ${line};` : ''}mso-padding-alt:${pad}px 12px"><a href="${esc(href)}"${href.startsWith('https:') ? ' target="_blank"' : ''} style="display:block;padding:${pad}px 12px;font-family:${FONT};font-size:17px;line-height:1.3;font-weight:700;color:${fg};text-decoration:none;border-radius:10px">${esc(label)}&nbsp; →</a></td></tr></table>`;
};
/** Хоёр хэсэг: утсанд дээр доороо, өргөн захидалд зэрэгцэнэ (STYLE). Хоорондын зай эхнийх нь доор: зэрэгцсэн эсэхийг хоёр дахь нь мэдэхгүй */
export const pair = (a, b, gap) => `<div class="l" style="padding:0 0 ${gap}">${a}</div><div class="r">${b}</div>`;
export const step = (s, i) => {
  const cell = `border-top:1px solid ${C.line};padding:12px 0;`;
  return `<tr><td width="34" valign="top" style="${cell}font-size:16px;line-height:1.5;font-weight:700;color:${C.brand}">${i + 1}</td><td valign="top" style="${cell}font-size:16px;line-height:1.5;color:${C.text}">${prose(s)}</td></tr>`;
};

/**
 * Утасны хэмжээ нь inline style-д, энд том дэлгэцийнх. 800-аас өргөн цонхонд хос хэсэг (`pair`) зэрэгцэнэ. Gmail @media-г ЦОНХНЫ өргөнөөр
 * боддог, захидлын самбар нь хамаагүй нарийн байж болно — тиймээс зэрэгцэх эсэхийг самбарын бодит өргөн шийднэ: дотоод өргөн 720 цэгээс
 * бага бол calc() нь асар том болж max-width-д тулна (дээр доороо), их бол сөрөг болж min-width-д тулна (зэрэгцэнэ). calc() мэддэггүй
 * програмд (Yahoo, Outlook.com) width:100% нь үлдэнэ (дээр доороо); дүрмийг бүхлээр нь хасдаг програмд float нь хамт хасагдана.
 */
const COLUMN = 'width:100% !important;width:calc((720px - 100%)*1000) !important;min-width:47% !important;max-width:100% !important';
const STYLE = [
  'a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important}',
  '@media (max-width:340px){.px{padding-left:12px !important;padding-right:12px !important}.out{padding-left:3px !important;padding-right:3px !important}}',
  '@media (min-width:390px){.h1{font-size:27px !important}}',
  '@media (min-width:600px){.px{padding-left:40px !important;padding-right:40px !important}.out{padding:26px 16px 36px !important}.h1{font-size:34px !important;letter-spacing:-.8px !important}.time{font-size:72px !important;letter-spacing:-3px !important;margin-right:24px !important}.day{font-size:21px !important}}',
  '@media (min-width:800px){.px{padding-left:56px !important;padding-right:56px !important}.h2{font-size:19px !important;line-height:1.3 !important}.hello{font-size:19px !important}.time{font-size:68px !important;margin-right:20px !important}.day{font-size:20px !important}.tap{padding:5px 0 !important}.air{padding-top:30px !important;padding-bottom:28px !important}'
    + `.l{float:left !important;${COLUMN}}.r{float:right !important;${COLUMN}}}`,
  // Лого, гарчгийг хамгийн өргөн цонхонд л томруулна: түүнээс нарийн цонхонд захидлын самбар нь утас шиг нарийн байж болно
  '@media (min-width:1200px){.logo{width:181px !important;height:50px !important}.h1{font-size:38px !important}}',
].join('');

/** Туршилт, жишээний тэмдэглэгээ */
export const markRow = (text) => (text ? row(`<p style="margin:0;font-size:14px;line-height:1.45;font-weight:700;color:${C.ink}">${prose(text)}</p>`, { bg: C.mark, pad: '12px 22px', style: 'border-radius:14px 14px 0 0;' }) : '');

/** Дээд тал: лого, нимгэн зураас, гарчиг */
export const headRow = (title, marked) => row(`<table ${TABLE}><tr><td style="padding:0 0 13px;font-size:20px;line-height:42px;font-weight:700;letter-spacing:1px;color:${C.brand}"><img class="logo" src="cid:${MAIL_LOGO.cid}" width="${MAIL_LOGO.width}" height="${MAIL_LOGO.height}" alt="${MAIL_LOGO.alt}" style="display:block;width:${MAIL_LOGO.width}px;height:${MAIL_LOGO.height}px;border:0"></td></tr>
<tr><td style="border-top:1px solid ${C.brand};border-bottom:1px solid ${C.brand};padding:13px 0 15px"><h1 class="h1" style="margin:0;font-size:24px;line-height:1.2;font-weight:700;letter-spacing:-.6px;color:${C.ink}">${esc(title)}</h1></td></tr></table>`,
  { pad: '20px 22px 0', style: marked ? '' : 'border-radius:14px 14px 0 0;' });

export const footRow = (text) => row(`<table ${TABLE}><tr><td style="padding:12px 0;font-size:14px;line-height:20px;font-weight:700;color:${C.text}">${esc(CONSULT_SENDER_NAME)}</td><td align="right" style="font-size:14px;line-height:20px;font-weight:700"><a href="https://${CLINIC_SITE}/" target="_blank" style="display:inline-block;padding:12px 0 12px 10px;white-space:nowrap;color:${C.brand};text-decoration:none">${CLINIC_SITE}</a></td></tr></table>
<p style="margin:0;font-size:13px;line-height:1.5;color:${C.muted}">${prose(text)}</p>`, { pad: '12px 22px 22px', style: `border-radius:0 0 14px 14px;border-top:1px solid ${C.line};` });

/**
 * Үзлэгийн цаг том тоогоор. `off` = болохоо больсон үзлэгийн цаг: бүдэг, дундуураа зураастай, хэзээ дуусахгүй нь.
 * @param {{ label: string, time: string, day: string, weekday: string, range: [string, string], off?: boolean }} m
 */
export const timeBlock = (m) => `<p style="margin:0 0 5px;font-size:12px;line-height:1.4;font-weight:700;letter-spacing:1.2px;color:${C.deep}">${m.label}</p>
<div style="font-size:0;line-height:0"><div class="time" style="display:inline-block;vertical-align:middle;margin:0 18px 4px 0;font-size:56px;line-height:1.05;font-weight:700;letter-spacing:-2px;white-space:nowrap;color:${m.off ? C.muted : C.brand}">${m.off ? `<s style="text-decoration:line-through">${m.time}</s>` : m.time}</div><div class="day" style="display:inline-block;vertical-align:middle;margin:0 0 4px;font-size:19px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:${C.ink}">${whole(m.day)}<br>${whole(m.weekday)}</div></div>
<p style="margin:6px 0 0;font-size:14px;line-height:1.5;color:${C.muted}">${m.off ? '' : `${whole(m.range[0])} (${whole(m.range[1])}), `}Улаанбаатарын&nbsp;цагаар</p>`;

/** Бүтэн захидал: `pre` = жагсаалтад гарах мөр, `rows` = картын мөрүүд */
export const frame = (subject, pre, rows) => `<!DOCTYPE html>
<html lang="mn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="format-detection" content="telephone=no,date=no,address=no,email=no"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(subject)}</title>
<style>${STYLE}</style>
<!--[if mso]><style>table,td,div,p,a,h1,h2{font-family:'Segoe UI',Arial,sans-serif!important}</style><![endif]--></head>
<body style="margin:0;padding:0;background:${C.page}"><div lang="mn">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page}">${esc(pre)}</div>
<table ${TABLE} bgcolor="${C.page}" style="background:${C.page}"><tr><td class="out" align="center" style="padding:10px 8px 22px;font-family:${FONT}">
<!--[if mso]><table role="presentation" width="680" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${TABLE} style="max-width:1080px;margin:0 auto;text-align:left">${rows.join('')}</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></div></body></html>`;

/** mailer.send-д дамжуулах хэлбэр */
export const letter = (subject, text, html) => ({ subject, text, html, images: [MAIL_LOGO] });

/** Админд хөтчөөр харуулах хувилбар: дотоод зураг (`cid:`) нь зөвхөн захидалд ажилладаг тул бичвэрт нь шигтгэнэ */
export const previewHtml = (mail) => mail.images.reduce((html, i) => html.replaceAll(`cid:${i.cid}`, `data:${i.type};base64,${i.base64}`), mail.html);
