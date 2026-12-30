/**
 * «Онлайн үзлэг» — АЖИЛТАНД очих захидал (цэвэр функц; хэзээ явахыг alerts.js шийднэ, загвар = mail-parts.js):
 *   · news — шинээр гарсан шийдэх зүйлс
 *   · day  — өглөө: өнөөдрийн үзлэгүүд, шийдээгүй үлдсэн зүйлийн тоо
 * Үйлчлүүлэгчийн нэр, утас, асуумжийн хариулт ОРОХГҮЙ (захидал шууданд үүрд үлддэг): цаг, эмч, юу болсныг л. Дэлгэрэнгүй нь админд.
 */
import { button, C, footRow, frame, headRow, letter, prose, row, TABLE } from './mail-parts.js';
import { CLINIC_SITE, CONSULT_SENDER_NAME, oneLine, whenLabels } from './texts.js';

export const ADMIN_PAGE = 'https://www.skinaid.mn/admin/#/consult';
/** Нэг захидалд нэрлэх үзлэгийн тоо; үлдсэнийг нь тоогоор */
export const MAX_ROWS = 12;

/** flow.js URGENT (тест тулгана) + `unlinked` = манайд бүртгэлгүй орсон үзлэг: юу болсон, юу хийх вэ */
export const STAFF_TEXT = Object.freeze({
  refund: 'Цаг цуцлагдсаны дараа төлбөр орсон. Төлбөрийг буцаана.',
  paid_cancelled: 'Төлсөн үзлэг цуцлагдсан. Өөр цаг санал болгох эсвэл төлбөрийг буцаана.',
  paid_waiting: 'Төлбөр орсон ч UB Beauty-д захиалга баталгаажаагүй тул урилга яваагүй. UB Beauty-д баталгаажуулна.',
  missing: 'Захиалга UB Beauty-д олдохгүй байна. UB Beauty-ээс шалгана.',
  ub_error: 'UB Beauty-ээс уншиж чадахгүй байна: цаг, төлбөрийн өөрчлөлт тусахгүй.',
  invite_failed: 'Урилга яваагүй байна. Үйлчлүүлэгч рүү залгана.',
  never_invited: 'Төлсөн үйлчлүүлэгчид урилга, эсвэл цаг шилжсэн мэдэгдэл очоогүй (эсвэл очсон нь тодорхойгүй) байхад үзлэгийн цаг өнгөрсөн. Залгаж үзлэг болсон эсэхийг лавлаад, болоогүй бол өөр цаг эсвэл буцаалтыг шийднэ.',
  update_failed: 'Цаг, эмч эсвэл хаягийн өөрчлөлт очоогүй байна. Үйлчлүүлэгч, эмчид утсаар хэлнэ.',
  cancel_failed: 'Үзлэг цуцлагдсан, эсвэл өөр эмчид шилжсэнийг хэлэх мэдэгдэл очоогүй байна. Үйлчлүүлэгч, эмчийн хэнд нь очоогүйг админаас хараад утсаар хэлнэ.',
  letter_failed: 'Урилгын захидал үйлчлүүлэгч, эмчийн аль нэгэнд очоогүй байна. Хэнд нь очоогүйг админаас хараад утсаар хэлнэ.',
  letter_unsure: 'Урилгын захидал очсон эсэх нь тодорхойгүй байна. Админаас хараад утсаар лавлана.',
  no_meet: 'Google Meet холбоос үүсээгүй тул урилга яваагүй байна. Админаас «Одоо шалгах» дарна.',
  doctor_email: 'Эмч энэ үзлэгийг мэдэхгүй байна: баталгаажсан хаяг алга. Эмчид утсаар хэлнэ.',
  on_hold: 'Төлбөргүй баталгаажсан тул урилга яваагүй. Төлбөрийг шалгаад, админаас урилгыг явуулна.',
  urgent: 'Асуумжид яаралтай байж болзошгүй шинж тэмдэглэсэн. Эмчид мэдэгдэж, үйлчлүүлэгч рүү залгана.',
  unlinked: 'Бүртгэлгүй орсон үзлэг: и-мэйл нь алга, урилга яваагүй. Залгаж и-мэйлийг нь асуугаад, админд бүртгэнэ.',
});

/**
 * @param {{ kind: 'news'|'day', nowMs: number, items: { startMs: number, doctor: string, codes?: string[], form?: boolean|null }[], open?: number }} v
 *   form = «day»: асуумж ирсэн эсэх (null = асуумж ажиллахгүй байгаа) · open = «day»: шийдээгүй үлдсэн үзлэгийн тоо
 */
function content(v) {
  const news = v.kind === 'news';
  const dayOf = (w) => { const [, m, d] = w.date.split('-').map(Number); return `${m}-р сарын ${d}`; };
  const today = dayOf(whenLabels(v.nowMs, v.nowMs + 1));
  const items = v.items.slice(0, MAX_ROWS).map((x) => {
    const w = whenLabels(x.startMs, x.startMs + 1);
    const doctor = oneLine(x.doctor, 80);
    return {
      head: `${news ? `${dayOf(w)}, ` : ''}${w.from}${doctor ? ` · Эмч ${doctor}` : ''}`,
      lines: news ? x.codes.map((c) => STAFF_TEXT[c]) : x.form === null ? [] : [x.form ? 'Асуумж ирсэн.' : 'Асуумж хараахан ирээгүй.'],
    };
  });
  const rest = v.items.length - items.length;
  const count = v.items.length;
  const title = news ? 'Онлайн үзлэг: шийдэх зүйл' : 'Өнөөдрийн онлайн үзлэг';
  const lead = news ? ['Дараах үзлэгт таны оролцоо хэрэгтэй.'] : [
    count ? `Өнөөдөр ${count} онлайн үзлэгтэй.` : 'Өнөөдөр онлайн үзлэг алга.',
    ...(v.open ? [`Шийдээгүй зүйлтэй ${v.open} үзлэг байна.`] : []),
  ];
  return {
    title, lead, items, rest: rest > 0 ? `Бусад ${rest} үзлэгийг админаас харна уу.` : '',
    subject: news ? `Шийдэх зүйл: онлайн үзлэг, ${items[0].head.split(' · ')[0]}${count > 1 ? ` ба бусад ${count - 1}` : ''}` : `${today}: онлайн үзлэг ${count}${v.open ? `, шийдээгүй ${v.open}` : ''}`,
    pre: news ? items[0].lines[0] : lead.join(' '),
    foot: 'Энэ захидалд үйлчлүүлэгчийн нэр, утас, хариулт ороогүй. Мэдэгдэл авах хаягийг админы «Онлайн үзлэг» цэсний «Тохиргоо»-ноос солино.',
  };
}

const toText = (m) => [
  m.title, '', m.lead.join(' '), '',
  ...m.items.flatMap((x) => [x.head, ...x.lines, '']), ...(m.rest ? [m.rest, ''] : []),
  `Админ: ${ADMIN_PAGE}`, '', `${CONSULT_SENDER_NAME} · ${CLINIC_SITE}`, m.foot,
].join('\n');

function toHtml(m) {
  const line = (s, style) => `<p style="margin:0;font-size:16px;line-height:1.5;${style}">${prose(s)}</p>`;
  const list = m.items.map((x) => `<tr><td style="border-top:1px solid ${C.line};padding:13px 0 14px">${line(x.head, `font-weight:700;color:${C.ink}`)}${x.lines.map((s) => line(s, `color:${C.text}`)).join('')}</td></tr>`).join('');
  return frame(m.subject, m.pre, [
    headRow(m.title, ''),
    row(m.lead.map((s) => line(s, `color:${C.text}`)).join(''), { pad: '18px 22px 16px' }),
    list ? row(`<table ${TABLE}>${list}</table>${m.rest ? line(m.rest, `color:${C.muted}`) : ''}`, { pad: '0 22px 6px' }) : '',
    row(button(ADMIN_PAGE, 'Админд нээх', { bg: C.brand, fg: '#ffffff' }), { pad: '14px 22px 26px' }),
    footRow(m.foot),
  ]);
}

/** @param {Parameters<typeof content>[0]} v @returns {{ subject: string, text: string, html: string, images: object[] }} mailer.send-д шууд дамжуулна */
export function staffMail(v) {
  const m = content(v);
  return letter(m.subject, toText(m), toHtml(m));
}
