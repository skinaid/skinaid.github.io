/**
 * «Онлайн үзлэг» — богино захидлууд (цэвэр функц; хэзээ, хэнд явахыг flow.js wantedLetter, wantedNote шийднэ, загвар = mail-parts.js):
 *   · form      — ЭМЧИД: асуумж ирлээ / нэмэлт зураг ирлээ
 *   · photos    — үйлчлүүлэгчид: эмч зураг дахин авахыг хүссэн
 *   · day       — үйлчлүүлэгчид: өмнөх өдрийн сануулга (асуумжаа бөглөөгүй, эсвэл эмч зураг дахин хүссэн бол түүнийг мөн)
 *   · soon      — үйлчлүүлэгчид: үзлэг эхлэхээс 3 цагийн өмнө, асуумжаа бөглөөгүй бол
 *   · cancelled — урилга авсан ХОЁУЛАНД (`to`): үзлэг цуцлагдсан. Буцаалтыг амлахгүй: төлбөрийн тухай ресепшн ярина
 *   · passed    — ӨМНӨХ эмчид: үзлэг өөр эмчид шилжсэн
 *
 * Хариулт, зураг, эмчийн бичсэн тайлбар, асуумж ирснийг хэлэх захидалд үйлчлүүлэгчийн нэр ОРОХГҮЙ: захидал хувийн шууданд үүрд үлддэг. Тэр
 * бүгд нэвтрэлт, хувийн холбоосын ард — захидалд зөвхөн түүнийг нээх товч байна. Ганц үл хамаарах зүйл: яаралтай шинж тэмдэглэсэн бол
 * эмчид «Анхаар» гэсэн мөр (ямар шинж болохыг бичихгүй). Нууцлалын бодлогод (privacy/index.html) яг ингэж бичсэн.
 *
 * «cancelled», «passed» нь НЭГ үзлэгийн тухай. Чөлөөлөгдсөн цагт нь өөр хүн (эсвэл тэр хүн өөрөө дахин) захиалж, шинэ урилга нь энэ захидлаас
 * ТҮРҮҮЛЖ очсон байж болно: «орох шаардлагагүй» гэдгийг түүнд хамаатуулж уншвал төлсөн үйлчлүүлэгч эмчгүй үлдэнэ. Тиймээс эмчид аль
 * үйлчлүүлэгчийнх болохыг (урилгад нь байсан нэр) бичиж, хоёуланд нь өөр урилга нь хүчинтэй гэдгийг хэлнэ.
 */
import { button, C, esc, footRow, frame, headRow, letter, link, markRow, p, pair, prose, row, TEL, timeBlock, whole } from './mail-parts.js';
import { CLINIC_PHONE, CLINIC_SITE, CONSULT_SENDER_NAME, oneLine, whenLabels } from './texts.js';

/** «Цуцлагдлаа», «шилжлээ» гэсэн захидал авсан эмчид: тэр цагт нь өөр үйлчлүүлэгч байж болно */
const STANDS = 'Энэ цагт өөр урилга авсан бол тэр нь хүчинтэй хэвээр.';

/**
 * @param {{ kind: 'form'|'photos'|'day'|'soon'|'cancelled'|'passed', to?: 'customer'|'doctor', lastName?: string, firstName?: string, doctorName?: string,
 *   startMs: number, endMs?: number, nowMs: number, meet?: string, link?: string, retake?: boolean, more?: boolean, urgent?: boolean, test?: boolean }} v
 *   to, startMs = «cancelled», «passed»: хэнд, түүний урилгад байсан цаг (дуусах цаг хэрэггүй); lastName = зөвхөн эдгээрт, эмчид
 *   link = эмчид: үзлэгийн хуудас; үйлчлүүлэгчид: асуумжийн хувийн холбоос ('' = бөглөсөн, хаагдсан)
 *   retake = асуумжаа илгээсэн, эмч зургийг нь дахин хүссэн · more = нэмэлт зураг (асуумж өөрөө өмнө нь ирсэн)
 */
function content(v) {
  const off = v.kind === 'cancelled' || v.kind === 'passed';
  const w = whenLabels(v.startMs, off ? v.startMs + 1 : v.endMs);
  const [, mm, dd] = w.date.split('-').map(Number);
  const day = `${mm}-р сарын ${dd}`;
  const near = whenLabels(v.nowMs, v.nowMs + 1).date === w.date ? 'өнөөдөр' : 'маргааш';
  const doctorName = oneLine(v.doctorName, 80);
  const first = oneLine(v.firstName, 60);
  const doctor = v.kind === 'form' || v.kind === 'passed' || v.to === 'doctor';
  const customer = off && doctor ? oneLine(`${v.lastName ?? ''} ${v.firstName ?? ''}`) : '';
  const who = customer ? `Үйлчлүүлэгч: ${customer}` : doctor || !doctorName ? '' : `Эмч ${doctorName}`;
  const again = (text) => ({ title: 'Зураг нэмж илгээх', text, button: 'Зураг оруулах', link: link(v.link) });
  const fill = !v.link ? null : v.retake ? again('Эмчийн тайлбарыг энэ товчоор орж уншаарай. Өмнөх хариултаа дахин бичих шаардлагагүй.')
    : { title: 'Үзлэгийн өмнөх асуумж', text: 'Арьсныхаа тод зургийг хамт оруулна уу. 5–10 минут болно.', button: 'Асуумж бөглөх', link: link(v.link) };
  const undone = v.retake ? 'Эмч арьсны зургийг тань дахин авахыг хүссэн. Үзлэгээс өмнө оруулна уу.' : 'Асуумжаа хараахан бөглөөгүй байна. Эмч үзлэгээс өмнө танилцах тул одоо бөглөнө үү.';
  const join = v.meet ? { title: 'Үзлэгт орох', text: '5 минутын өмнө, энэ захидал ирсэн Google хаягаараа нэвтэрч орно уу.', button: 'Google Meet-ээр нэгдэх', link: link(v.meet) } : null;

  const by = {
    form: () => ({
      title: v.more ? 'Нэмэлт зураг ирлээ' : 'Асуумж ирлээ',
      lead: [v.more ? 'Үйлчлүүлэгч нэмэлт зураг илгээлээ.' : 'Үйлчлүүлэгч үзлэгийн өмнөх асуумжаа илгээлээ.'],
      alert: v.urgent ? `Анхаар: яаралтай байж болзошгүй шинж тэмдэглэсэн байна. Үзлэгийн цагийг хүлээлгүй нээж үзээд, шаардлагатай бол үйлчлүүлэгч рүү залгана уу. Дугаар нь ресепшнд бий: ${CLINIC_PHONE}.` : '',
      main: { title: 'Хариулт, зураг', text: 'Энэ захидал ирсэн Google хаягаараа нэвтэрнэ. Зураг тодорхойгүй бол тэндээс дахин авахуулах хүсэлт илгээж болно.', button: 'Хариулт, зургийг нээх', link: link(v.link) },
      foot: 'Энэ захидалд хариулт, зураг ороогүй. Тэднийг зөвхөн нэвтэрсэн эмч харна.',
    }),
    photos: () => ({
      title: 'Зургаа дахин авч илгээнэ үү',
      lead: ['Эмч таны арьсны зургийг дахин авахыг хүсэж байна.', 'Эмчийн тайлбарыг доорх товчоор орж уншаарай.'],
      main: again('Өдрийн гэрэлд, ойроос, тод аваарай. Өмнөх хариултаа дахин бичих шаардлагагүй.'),
    }),
    day: () => ({
      title: `Онлайн үзлэг ${near}`,
      lead: [`Таны онлайн үзлэг ${near} ${w.from} цагт болно.`, ...(fill ? [undone] : [])],
      main: fill ?? join, second: fill ? join : null,
    }),
    soon: () => ({
      title: 'Асуумжаа бөглөнө үү',
      lead: [`Таны онлайн үзлэг ${near} ${w.from} цагт эхэлнэ.`, 'Эмч урьдчилан танилцахын тулд асуумжаа одоо бөглөж, зургаа оруулна уу.'],
      main: fill, second: join,
    }),
    cancelled: () => ({
      title: 'Онлайн үзлэг цуцлагдлаа',
      ...(doctor ? { lead: ['Энэ онлайн үзлэг цуцлагдсан тул та орох шаардлагагүй.', STANDS], main: null, label: 'ЦУЦЛАГДСАН ҮЗЛЭГ' } : {
        lead: ['Энэ цагийн онлайн үзлэг тань цуцлагдсан.', 'Өмнө илгээсэн урилга хүчингүй болсон.', 'Дахин цаг захиалсан бол шинэ урилга тань хүчинтэй.'],
        main: { title: 'Шинэ цаг, төлбөр', text: 'Шинэ цаг товлох, төлбөрийн талаар асуух бол доорх дугаарт залгаарай.', button: `${CLINIC_PHONE} руу залгах`, link: TEL, plain: CLINIC_PHONE },
        label: 'ЦУЦЛАГДСАН ЦАГ',
      }),
    }),
    passed: () => ({
      title: 'Үзлэг өөр эмчид шилжлээ', lead: ['Энэ онлайн үзлэгийг өөр эмч хийхээр болсон тул та орох шаардлагагүй.', STANDS], main: null, label: 'ШИЛЖСЭН ҮЗЛЭГ',
    }),
  }[v.kind]();

  return {
    foot: `Энэ захидал зөвхөн танд зориулагдсан.${off ? '' : ' Холбоосыг бусдад бүү дамжуулаарай.'}`, alert: '', second: null, label: 'ҮЗЛЭГИЙН ЦАГ', ...by, off,
    mark: v.test ? 'ЖИШЭЭ ЗАХИДАЛ. Жинхэнэ үзлэг биш, нэр, цаг нь жишээ.' : '',
    subject: `${v.test ? 'ЖИШЭЭ: ' : ''}${by.alert ? 'Анхаар. ' : ''}${by.title}: ${day}, ${w.from}`,
    // Утасны жагсаалтад гарчгийн хажууд харагдах мөр: эмчид ХЭНИЙХ нь цуцлагдсан, шилжсэн нь эхэнд
    pre: `${customer ? `${who}. ` : ''}${w.weekday} гараг, ${w.from}${off ? '' : `–${w.to}`}. ${off ? by.lead.slice(1).join(' ') : by.lead.at(-1)}`,
    hello: `Сайн байна уу${doctor ? (doctorName ? `, ${doctorName} эмч ээ` : '') : first ? `, ${first}` : ''}?`,
    time: w.from, day, weekday: `${w.weekday} гараг`, range: off ? null : [`${w.from}–${w.to}`, `${Math.round((v.endMs - v.startMs) / 60_000)} минут`],
    who,
    help: doctor || off ? '' : `Асуух зүйл байвал ${CLINIC_PHONE}`,
  };
}

const toText = (m) => [
  ...(m.mark ? [m.mark, ''] : []),
  m.title, '',
  m.hello, ...(m.alert ? [m.alert] : []), m.lead.join(' '), '',
  `${m.label[0]}${m.label.slice(1).toLowerCase()}: ${m.day}, ${m.weekday}, ${m.off ? `${m.time} (` : `${m.range[0]} (${m.range[1]}, `}Улаанбаатарын цагаар)`, ...(m.who ? [m.who] : []), '',
  ...[m.main, m.second].filter(Boolean).flatMap((b) => [b.title, b.text, b.plain ?? b.link, '']),
  ...(m.help ? [m.help, ''] : []),
  `${CONSULT_SENDER_NAME} · ${CLINIC_SITE}`,
  m.foot,
].join('\n');

function toHtml(m) {
  const alert = m.alert ? `<p style="margin:0 0 14px;padding:12px 14px;border:2px solid ${C.brand};border-radius:10px;font-size:16px;line-height:1.5;font-weight:700;color:${C.ink}">${prose(m.alert)}</p>` : '';
  const when = row(pair(`<p class="hello" style="margin:0 0 3px;font-size:16px;line-height:1.55;font-weight:700;color:${C.ink}">${prose(m.hello)}</p>
${alert}<p style="margin:0;font-size:16px;line-height:1.55;color:${C.text}">${m.lead.map(prose).join('<br>')}</p>`,
  `${timeBlock(m)}${m.who ? `<p style="margin:2px 0 0;font-size:16px;line-height:1.5;font-weight:700;color:${C.ink}">${esc(m.who)}</p>` : ''}`, '20px'), { pad: '18px 22px 24px', cls: ' air' });
  const main = m.main ? row(pair(`<p style="margin:0 0 4px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:#ffffff">${prose(m.main.title)}</p>
<p style="margin:0;font-size:16px;line-height:1.5;color:${C.onBrand}">${prose(m.main.text)}</p>`,
  button(m.main.link, m.main.button, { bg: '#ffffff', fg: C.deep }), '16px'), { bg: C.brand, pad: '24px 22px 26px', cls: ' air' }) : '';
  const second = m.second ? row(pair(`<h2 class="h2" style="margin:0 0 4px;font-size:21px;line-height:1.3;font-weight:700;letter-spacing:-.2px;color:${C.ink}">${prose(m.second.title)}</h2>${p(m.second.text, 'margin:0;')}`,
    button(m.second.link, m.second.button, { bg: C.card, fg: C.brand, line: C.brand }), '16px'), { pad: '26px 22px 24px', cls: ' air' }) : '';
  const help = m.help ? row(`<p style="margin:0;font-size:15px;line-height:1.5;color:${C.text}">${prose(m.help).replace(whole(CLINIC_PHONE), `<a href="${TEL}" class="tap" style="display:inline-block;padding:10px 0;white-space:nowrap;color:${C.brand};font-weight:700;text-decoration:underline">${CLINIC_PHONE}</a>`)}</p>`,
    { pad: '14px 22px 14px', style: m.second ? `border-top:1px solid ${C.line};` : '' }) : '';
  // Гарчгийн сүүлийн хоёр үгийг салгахгүй: утсан дээр «үү» ганцаараа дараагийн мөрөнд үлдэхгүй
  const title = m.title.replace(/ (?=\S+$)/u, '\u00a0');
  return frame(m.subject, m.pre, [markRow(m.mark), headRow(title, m.mark), when, main, second, help, footRow(m.foot)]);
}

/** @param {Parameters<typeof content>[0]} v @returns {{ subject: string, text: string, html: string, images: object[] }} mailer.send-д шууд дамжуулна */
export function noticeMail(v) {
  const m = content(v);
  return letter(m.subject, toText(m), toHtml(m));
}
