/**
 * «Онлайн үзлэг» — ЭМЧИД очих анхны захидал (цэвэр функц, загвар = mail-parts.js): хуудсандаа нэг удаа нэвтэрч хаягаа баталгаажуулна
 * (settings.js `ok`). Админ «Тохиргоо»-ноос илгээнэ (admin-api.js `signin-mail`), өөрөө хэзээ ч явахгүй. Хуудасны бичээсүүдийг хашилтад яг
 * тэр чигээр нь нэрлэдэг (тест admin/online-той тулгана).
 */
import { button, C, footRow, frame, h2, headRow, letter, link, p, prose, row, step, TABLE } from './mail-parts.js';
import { CLINIC_SITE, CONSULT_SENDER_NAME } from './texts.js';

/** @param {{ link: string, open: boolean }} v link = эмчийн хуудас · open = бүх үйлчлүүлэгчид нээлттэй (хуудсанд нь үзлэг байж болно) */
function content(v) {
  const page = link(v.link);
  return {
    page, subject: 'SkinAid онлайн үзлэг: эмчийн хуудсандаа нэвтэрнэ үү', pre: 'Энэ захидал ирсэн Google хаягаараа нэг удаа нэвтэрнэ.',
    title: 'Онлайн үзлэгийн хуудас', hello: 'Сайн байна уу, эмчээ?',
    lead: 'Онлайн үзлэгийн хуудас тань бэлэн боллоо. Эхлээд нэг удаа нэвтэрнэ үү. Дараа нь үзлэгийн урилга энэ хаягт ирж, үйлчлүүлэгчийн асуумж, зургийг уг хуудаснаас үзнэ.',
    button: 'Хуудсыг нээх', how: 'Хэрхэн нэвтрэх вэ',
    steps: [
      '«Google-ээр нэвтрэх» товчийг дарна.', 'Энэ захидал ирсэн Google хаягаа сонгоно.',
      v.open ? 'Үзлэгийн жагсаалт гарвал болсон гэсэн үг.' : '«Ирэх онлайн үзлэг алга» гэж гарвал болсон гэсэн үг.',
    ],
    notes: [
      `Нэвтрэх цонх нээгдэхгүй бол ${page.replace('https://', '')} хаягийг Safari эсвэл Chrome дээр нээнэ үү.`,
      ...(v.open ? [] : ['Шинэ журмаар эхлэх өдрийг тусад нь мэдэгдэнэ.']),
    ],
    foot: 'Энэ захидлыг SkinAid эмнэлгийн онлайн үзлэг хийдэг эмчид илгээдэг. Бид захидлаар нууц үг асуудаггүй.',
  };
}

const toText = (m) => [
  m.title, '', m.hello, '', m.lead, '', `${m.button}: ${m.page}`, '', m.how, ...m.steps.map((s, i) => `${i + 1}. ${s}`), '', ...m.notes, '',
  `${CONSULT_SENDER_NAME} · ${CLINIC_SITE}`, m.foot,
].join('\n');

const toHtml = (m) => frame(m.subject, m.pre, [
  headRow(m.title, ''),
  row(`<p class="hello" style="margin:0 0 10px;font-size:17px;line-height:1.4;font-weight:700;color:${C.ink}">${prose(m.hello)}</p>${p(m.lead, 'margin:0 0 18px;')}<div style="max-width:420px">${button(m.page, m.button, { bg: C.brand, fg: '#ffffff' })}</div>`, { pad: '18px 22px 24px' }),
  row(`${h2(m.how)}<table ${TABLE}>${m.steps.map(step).join('')}</table>${m.notes.map((s) => p(s, 'margin:12px 0 0;')).join('')}`, { pad: '4px 22px 24px' }),
  footRow(m.foot),
]);

/** @param {Parameters<typeof content>[0]} v @returns {{ subject: string, text: string, html: string, images: object[] }} mailer.send-д шууд дамжуулна */
export function signinMail(v) {
  const m = content(v);
  return letter(m.subject, toText(m), toHtml(m));
}
