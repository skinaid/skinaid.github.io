/* ==========================================================================
   SKIN AID — consult-form-schema.js (ES module, ЦЭВЭР: DOM, сүлжээ, импортгүй)
   «Онлайн үзлэг»-ийн АСУУМЖИЙН ганц эх: асуулт, хариултын сонголт, хэнд гарах, шалгалт, яаралтай үеийн бичвэр, зургийн заавар.
   Асуумжийн хуудас (consult-form.js) үүгээр зурж шалгана; сервер (api/_lib/consult/forms.js) ЯГ ҮҮГЭЭР дахин шалгаж, эмчид
   харагдах мөрүүдийг гаргаж хадгална. Асуулт өөрчлөхөд зөвхөн энэ файлыг засна (FORM_VERSION-ийг шинэчилнэ): өмнө ирсэн
   асуумжид тухайн үед нь асуусан бичвэр хэвээр үлдэнэ.
   Эмнэлгийн агуулга нь ТӨСӨЛ — эмнэлгийн эмч хянаж батална. Тест: tools/test/consult-form-schema.test.mjs
   ========================================================================== */

export const FORM_VERSION = '2026-12-30c';

/** Зураг: арьсны зураг заавал (min), хэрэглэж буй бүтээгдэхүүний шошго сонголтоор. Хэмжээг хөтөч багасгаж, сервер дахин шалгана */
export const PHOTO = Object.freeze({
  min: 2,
  max: { skin: 10, label: 4 },
  side: 2400,            // урт талын дээд хэмжээ (цэг): тосгож үзэхэд хангалттай, утасны сүлжээнд хөнгөн
  minSide: 600,          // богино тал нь үүнээс бага бол авахгүй
  bytes: 3_000_000,      // нэг зургийн дээд хэмжээ (Vercel функцийн хүсэлтийн хязгаар 4.5 MB)
});
export const PHOTO_KINDS = Object.freeze(Object.keys(PHOTO.max));

export const ADULT = 18;
const PREGNANCY_AGE = [12, 55];

/* ---------- Анхааруулга ---------- */
/** Зураг авах газар бүрт ил харагдана (зөвхөн заавар дотор биш) */
export const NO_PRIVATE = 'Нууц эрхтэн орчмын зураг битгий илгээгээрэй.';
/** urgent = эмчид «Анхаар» тэмдэгтэй очно. Бичвэр бүр ТӨСӨЛ — эмч хянана */
export const ALERTS = Object.freeze({
  emergency: { urgent: true, call: '103', text: 'Яаралтай тусламж хэрэгтэй байж болзошгүй. Онлайн үзлэгээ хүлээлгүй 103 руу залгах эсвэл ойрын эмнэлэгт яаралтай хандана уу.' },
  mole: { urgent: true, call: '7600-0505', text: 'Мэнгэний өөрчлөлтийг эмнэлэгт биечлэн үзүүлэх нь зүйтэй. Цаг авах бол 7600-0505 руу залгана уу.' },
  acne: { urgent: true, call: '7600-0505', text: 'Яаралтай эмчид биечлэн хандана уу. Цаг авах бол 7600-0505 руу залгана уу.' },
  private: { urgent: false, call: '', text: `${NO_PRIVATE} Энэ хэсгийн асуудлыг эмчтэйгээ видео дуудлагаар ярилцана.` },
});
export const NOT_EMERGENCY = 'Онлайн үзлэг яаралтай тусламж биш. Амьсгал давчдах, нүүр, уруул, хоолой хавагнах, арьс өргөн талбайгаар цэврүүтэж хуурах, өндөр халуурах үед 103 руу залгана уу.';

/* ---------- Зөвшөөрөл ---------- */
export const TERMS = Object.freeze({
  title: 'Онлайн үзлэгийн нөхцөл',
  lines: [
    'Эмчийн зөвлөгөө таны өгсөн мэдээлэл, зурагт үндэслэнэ.',
    'Биечилсэн үзлэгээс нарийвчлал нь бага байж болно.',
    'Эмч шаардлагатай гэж үзвэл эмнэлэгт биечлэн үзүүлэхийг зөвлөнө.',
  ],
});
export const PRIVACY = Object.freeze({
  title: 'Таны мэдээллийг хэрхэн ашиглах вэ',
  lines: [
    ['Мэдээлэл хариуцагч', 'SkinAid арьсны өвчин, гоо заслын эмнэлэг (Eco Beauty Nature LLC), 7600-0505, info@skinaid.mn'],
    ['Зорилго', 'онлайн үзлэгээр эмчийн зөвлөгөө өгөх, цаг товлох, холбогдох. Сурталчилгаа, сургалтад ашиглахгүй, нийтэд ил болгохгүй'],
    ['Цуглуулах мэдээлэл', 'овог, нэр, утас, и-мэйл, нас, хүйс, асуумжийн хариулт, арьсны зураг. Өөр хүний өмнөөс бөглөвөл тэр хүний, хүүхэд бол асран хамгаалагчийн овог, нэр'],
    ['Хэн үзэх вэ', 'хариуцсан эмч, эмнэлгийн эрх бүхий ажилтан'],
    ['Хадгалах хугацаа', 'үзлэгээс хойш 12 сар, дараа нь автоматаар устгана'],
    ['Хаана хадгалах вэ', 'гадаад дахь серверт: хариултыг Google, зургийг Vercel (хоёулаа Япон). Урилга, захидал, видео дуудлага Google-ээр, захиалга, утас, төлбөр UB Beauty-ээр дамжина'],
    ['Зөвшөөрлөө буцаах, мэдээллээ устгуулах', 'info@skinaid.mn, 7600-0505'],
  ],
});

/* ---------- Асуулт ---------- */
/**
 * type: check (чагт) · one (нэгийг) · many (хэд хэдийг; most = хамгийн ихдээ хэдийг, full = тэр тоонд хүрэхэд хэлэх үг) · text · name · age
 * req  = заавал; when(a) = зөвхөн энэ үед гарна (a = ӨМНӨХ асуултуудын шалгагдсан хариулт); sub = өмнөх асуултынхаа үргэлжлэл
 * opts = [код, бичвэр, { alert, mark, alone }]: mark = эмчид тодруулна (асуултынх = ямар ч хариулт), alone = бусадтай хамт сонгогдохгүй («Үгүй»);
 *   alert = анхааруулгын код, эсвэл өмнөх хариултаас хамаарвал (a) => код | ''
 */
const YES_NO = [['yes', 'Тийм'], ['no', 'Үгүй']];
const MARKED = [['yes', 'Тийм', { mark: true }], ['no', 'Үгүй']];
const HAVE = [['yes', 'Байгаа'], ['no', 'Байхгүй']];
const UNKNOWN = ['unknown', 'Мэдэхгүй'];
const fertile = (a) => a.sex === 'female' && a.age >= PREGNANCY_AGE[0] && a.age <= PREGNANCY_AGE[1];
/** Жирэмсэн гэж хариулсан хүнээс жирэмслэх төлөвлөгөө, сарын тэмдгийг асуухгүй */
const cycling = (a) => fertile(a) && a.pregnant !== 'yes';
/** Гол зовиурын (хоёр хүртэл сонгоно) аль нэг нь энэ мөн үү */
const complains = (a, code) => Array.isArray(a.complaint) && a.complaint.includes(code);
/** Мэнгэ, ургацгаар хандсан хүний цус гарах, тархах шинж: яаралтай шинжийн асуултад «Аль нь ч үгүй» гэсэн ч анхааруулна */
const moleSign = (a) => (complains(a, 'mole') ? 'mole' : '');
/** Асуудал ЗӨВХӨН нууц эрхтэн орчимд: арьсны зураг огт асуухгүй, өмнө нь оруулсан ч эмчид очихгүй (form-api.js submit) */
export const privateOnly = (a) => Array.isArray(a.where) && a.where.length > 0 && a.where.every((x) => x === 'private');

export const STEPS = Object.freeze([
  {
    id: 'start',
    title: 'Эхлэхийн өмнө',
    ask: [
      { id: 'terms', type: 'check', req: true, label: 'Онлайн үзлэгийн нөхцөлтэй танилцлаа, зөвшөөрч байна.' },
      { id: 'consent', type: 'check', req: true, label: 'Эрүүл мэндийн мэдээлэл, зургийг минь эмчийн зөвлөгөө өгөх зорилгоор цуглуулж, хадгалж, хариуцсан эмч болон эмнэлгийн эрх бүхий ажилтан үзэхийг зөвшөөрч байна.' },
    ],
  },
  {
    id: 'about',
    title: 'Үзлэгт орох хүн',
    ask: [
      { id: 'who', type: 'one', req: true, label: 'Үзлэгт хэн орох вэ?', opts: [['self', 'Цаг захиалсан хүн өөрөө'], ['other', 'Өөр хүн (жишээ нь хүүхэд минь)']] },
      { id: 'whoName', type: 'name', req: true, sub: true, when: (a) => a.who === 'other', label: 'Үзлэгт орох хүний овог, нэр' },
      { id: 'age', type: 'age', req: true, label: 'Нас', hint: 'Нэг нас хүрээгүй бол 0 гэж бичнэ үү.' },
      { id: 'guardian', type: 'name', req: true, sub: true, when: (a) => a.age < ADULT, label: 'Эцэг эх, асран хамгаалагчийн овог, нэр', hint: '18 нас хүрээгүй хүний асуумжийг эцэг эх, асран хамгаалагч нь бөглөнө.' },
      { id: 'relation', type: 'one', req: true, sub: true, when: (a) => a.age < ADULT, label: 'Та хүүхдийн хэн нь вэ?', opts: [['mother', 'Ээж'], ['father', 'Аав'], ['guardian', 'Асран хамгаалагч']] },
      { id: 'guardianOk', type: 'check', req: true, sub: true, when: (a) => a.age < ADULT, label: 'Би хүүхдийн хууль ёсны төлөөлөгч. Онлайн үзлэгийг зөвшөөрч байна, үзлэгийн үеэр хамт байна.' },
      { id: 'sex', type: 'one', req: true, label: 'Хүйс', opts: [['female', 'Эмэгтэй'], ['male', 'Эрэгтэй']] },
      { id: 'pregnant', type: 'one', req: true, when: fertile, label: 'Жирэмсэн үү?', opts: [...MARKED, ['unknown', 'Мэдэхгүй', { mark: true }]] },
      { id: 'nursing', type: 'one', req: true, when: fertile, label: 'Хөхүүл үү?', opts: MARKED },
      { id: 'planning', type: 'one', when: cycling, label: 'Ойрын 6 сард жирэмслэхээр төлөвлөж байгаа юу?', opts: MARKED },
    ],
  },
  {
    id: 'skin',
    title: 'Юу зовоож байна вэ?',
    ask: [
      {
        // Хоёр хүртэл (эзэмшигч 2026-12-30): хоёр зовиуртай хүн нэгийг нь орхихгүй. Аль нэг нь «Батга» бол батганы алхам гарна, аль нэг нь
        // «Мэнгэ, ургацаг» бол цус гарах, тархах шинжид анхааруулна. «Бусад» гэвэл юу болохыг нь бичүүлнэ.
        id: 'complaint', type: 'many', most: 2, req: true, label: 'Гол зовиур аль нь вэ?', hint: 'Хоёр хүртэлийг сонгож болно.',
        full: 'Хоёрыг сонголоо. Солих бол сонгосныхоо нэгийг дахин дарж арилгана.',
        opts: [['acne', 'Батга'], ['pigment', 'Нөсөө, толбо'], ['rash', 'Тууралт, харшил'], ['itch', 'Загатнаа, хуурайшилт'], ['mole', 'Мэнгэ, ургацаг'], ['hair', 'Үс, хуйх'], ['nail', 'Хумс'], ['scar', 'Сорви'], ['other', 'Бусад']],
      },
      { id: 'complaintOther', type: 'text', req: true, sub: true, when: (a) => complains(a, 'other'), label: 'Бусад зовиураа бичнэ үү' },
      {
        id: 'symptoms', type: 'many', req: true, label: 'Одоо ямар шинж тэмдэг байна вэ?',
        // Хөнгөн шинжээс нь эхэлнэ
        opts: [['itch', 'Загатнана'], ['red', 'Улайна'], ['flake', 'Гуужина, хуурайшина'], ['burn', 'Хорсоно'], ['pain', 'Өвдөнө'], ['swell', 'Хавдана'], ['blister', 'Цэврүү'], ['ooze', 'Шүүс гарна'],
          ['bleed', 'Цус гарна', { alert: moleSign }], ['none', 'Шинж тэмдэггүй', { alone: true }]],
      },
      {
        id: 'where', type: 'many', req: true, label: 'Биеийн аль хэсэгт вэ?',
        opts: [['face', 'Нүүр'], ['scalp', 'Хуйх'], ['neck', 'Хүзүү'], ['chest', 'Цээж, хэвлий'], ['back', 'Нуруу'], ['arm', 'Гар'], ['leg', 'Хөл'], ['private', 'Бэлэг эрхтэн, хошного орчим', { alert: 'private' }], ['other', 'Бусад']],
      },
      { id: 'since', type: 'one', req: true, label: 'Хэзээнээс эхэлсэн бэ?', opts: [['week', '1 долоо хоног хүрээгүй'], ['month', '1–4 долоо хоног'], ['half', '1–6 сар'], ['year', '6–12 сар'], ['years', '1 жилээс дээш']] },
      // Заавал БИШ (эзэмшигч 2026-12-30): бичихийг хүсээгүй хүн алгасна. Асуултын үг ч эзэмшигчийнх («Юу болсныг өөрийн үгээр…» байсан).
      { id: 'story', type: 'text', max: 1500, label: 'Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү', hint: 'Анх юу гарсан, хэрхэн өөрчлөгдсөн, одоо ямар байгааг 2–3 өгүүлбэрээр.' },
      { id: 'trigger', type: 'text', label: 'Юунаас болж эхэлсэн, ямар үед сэдэрдэг гэж боддог вэ?' },
      { id: 'trend', type: 'one', label: 'Сүүлийн үед хэрхэн өөрчлөгдөж байна вэ?', opts: [['worse', 'Тархаж, нэмэгдэж байна', { alert: moleSign }], ['same', 'Хэвэндээ'], ['better', 'Багасаж байна']] },
      { id: 'impact', type: 'one', label: 'Сэтгэл санаа, өдөр тутмын амьдралд тань хэр нөлөөлж байна вэ?', opts: [['none', 'Огт үгүй'], ['little', 'Бага зэрэг'], ['quite', 'Нэлээд'], ['much', 'Маш их', { mark: true }]] },
      { id: 'question', type: 'text', label: 'Эмчээс юуг хамгийн их асуухыг хүсэж байна вэ?' },
      // Яаралтай шинжийн шалгалт алхмын ТӨГСГӨЛД: хуудас арьсны энгийн асуултаар эхэлнэ (эзэмшигч 2026-12-30). 103-ын анхааруулга, залгах товч
      // 1-р алхамд аль хэдийн байгаа (NOT_EMERGENCY). `when`, `alert` функц зөвхөн ӨМНӨХ хариултад тулгуурладаг: `complaint` нь `symptoms`, `trend`-ээс өмнө.
      {
        id: 'signs', type: 'many', req: true, label: 'Дараах шинжүүдийн аль нэг нь одоо байна уу?',
        hint: 'Ховор тохиолддог хүнд шинжүүд. Байхгүй бол «Аль нь ч үгүй»-г сонгоно.',
        opts: [
          ['swelling', 'Уруул, нүүр, хэл, хоолой хавагнах эсвэл амьсгалахад хэцүү', { alert: 'emergency' }],
          ['peeling', 'Арьс өргөн талбайгаар цэврүүтэж хуурах, ам, нүд шархлах (ялангуяа шинэ эм уусны дараа)', { alert: 'emergency' }],
          ['fever', 'Тууралттай зэрэгцэн өндөр халуурах, чичрэх, улайлт хурдан тархах', { alert: 'emergency' }],
          ['mole', 'Мэнгэ хурдан томрох, өнгө, хэлбэр нь өөрчлөгдөх, цус гарах', { alert: 'mole' }],
          ['none', 'Аль нь ч үгүй', { alone: true }],
        ],
      },
    ],
  },
  {
    id: 'history',
    title: 'Эмчилгээ, эм, харшил',
    ask: [
      { id: 'treated', type: 'one', req: true, label: 'Энэ асуудлаар урьд нь эмчид үзүүлж, эмчилгээ хийлгэж байсан уу?', opts: YES_NO },
      { id: 'treatedHow', type: 'text', req: true, sub: true, when: (a) => a.treated === 'yes', label: 'Хэзээ, ямар эмчилгээ хийлгэсэн, үр дүн нь ямар байсан бэ?' },
      { id: 'using', type: 'text', label: 'Энэ асуудалдаа одоо юу хэрэглэж байна вэ?', hint: 'Тос, эмийн нэр, өдөрт хэдэн удаа, хэдий хугацаанд. Нэрийг нь мэдэхгүй бол зургийн хэсэгт шошгоны зургийг оруулж болно.' },
      { id: 'meds', type: 'one', req: true, label: 'Тогтмол ууж, хэрэглэдэг өөр эм, витамин, нэмэлт бүтээгдэхүүн байна уу?', hint: 'Жирэмслэлтээс хамгаалах эм, дааврын эм, булчин өсгөх бэлдмэл мөн орно.', opts: HAVE },
      { id: 'medsWhat', type: 'text', req: true, sub: true, when: (a) => a.meds === 'yes', label: 'Нэрийг нь бичнэ үү' },
      { id: 'allergy', type: 'one', req: true, label: 'Эм, хоол хүнс, гоо сайхны бүтээгдэхүүнд харшилтай юу?', opts: [...MARKED, UNKNOWN] },
      { id: 'allergyWhat', type: 'text', req: true, sub: true, mark: true, when: (a) => a.allergy === 'yes', label: 'Юунд, ямар урвал өгдөг вэ?' },
      { id: 'illness', type: 'one', req: true, label: 'Архаг өвчин эсвэл урьд өвчилж байсан арьсны өвчин байна уу?', hint: 'Жишээ нь ходоод, элэг, бамбай булчирхай, чихрийн шижин.', opts: HAVE },
      { id: 'illnessWhat', type: 'text', req: true, sub: true, when: (a) => a.illness === 'yes', label: 'Ямар өвчин вэ? Сүүлийн үеийн шинжилгээний хариу байвал мөн бичнэ үү', hint: 'Жишээ нь хеликобактерийн шинжилгээ.' },
      { id: 'family', type: 'one', label: 'Гэр бүлд тань ижил төстэй арьсны өвчин, харшил байдаг уу?', opts: [...YES_NO, UNKNOWN] },
      { id: 'care', type: 'text', when: (a) => !complains(a, 'acne'), label: 'Өдөр тутам арьсаа хэрхэн арчилдаг вэ?' },
    ],
  },
  {
    id: 'acne',
    title: 'Батганы тухай',
    when: (a) => complains(a, 'acne'),
    ask: [
      { id: 'acneSevere', type: 'one', req: true, label: 'Цээж, нуруунд гэнэт олон том, өвдөлттэй, шархалсан батга гарч, халуурах, үе мөч өвдөх шинж байна уу?', opts: [['yes', 'Тийм', { alert: 'acne' }], ['no', 'Үгүй']] },
      { id: 'acneKind', type: 'many', label: 'Ямар батга зонхилж байна вэ?', opts: [['comedo', 'Хар, цагаан цэг'], ['papule', 'Улаан гүвдрүү'], ['pustule', 'Идээт'], ['nodule', 'Гүн, өвдөлттэй зангилаа'], ['unknown', 'Мэдэхгүй', { alone: true }]] },
      { id: 'acneMarks', type: 'many', req: true, label: 'Сорви, толбо үлдэж байна уу?', opts: [['no', 'Үгүй', { alone: true }], ['spot', 'Толбо'], ['pit', 'Хонхор сорви'], ['raised', 'Товгор сорви']] },
      {
        id: 'acneTried', type: 'many', label: 'Батганд урьд нь юу хэрэглэж байсан бэ?',
        opts: [['bpo', 'Бензоил пероксид'], ['retinoid', 'Ретиноид тос'], ['abCream', 'Антибиотик тос'], ['abOral', 'Уудаг антибиотик'], ['iso', 'Изотретиноин (Роаккутан г.м.)'], ['pill', 'Жирэмслэлтээс хамгаалах эм'], ['procedure', 'Пилинг, лазер'], ['nothing', 'Юу ч хэрэглэж байгаагүй', { alone: true }]],
      },
      { id: 'acneTriedHow', type: 'text', sub: true, when: (a) => (a.acneTried ?? []).some((x) => x !== 'nothing'), label: 'Үр дүн, гаж нөлөө нь ямар байсан бэ?' },
      { id: 'careMorning', type: 'text', req: true, label: 'Өглөө арьсаа хэрхэн арчилдаг вэ?', hint: 'Дарааллаар нь, бүтээгдэхүүний нэртэй. Арчилдаггүй бол «үгүй» гэж бичнэ үү.' },
      { id: 'careEvening', type: 'text', req: true, label: 'Орой арьсаа хэрхэн арчилдаг вэ?' },
      { id: 'diet', type: 'many', label: 'Эдгээрээс ихээр хэрэглэдэг зүйл байна уу?', opts: [['dairy', 'Сүү, сүүн бүтээгдэхүүн'], ['sweet', 'Чихэрлэг зүйл'], ['protein', 'Уургийн нэмэлт'], ['none', 'Аль нь ч үгүй', { alone: true }]] },
      { id: 'cycle', type: 'one', when: cycling, label: 'Сарын тэмдэг тогтмол ирдэг үү?', opts: YES_NO },
      { id: 'cycleAcne', type: 'one', when: cycling, label: 'Сарын тэмдгийн өмнө батга нэмэгддэг үү?', opts: [...YES_NO, UNKNOWN] },
      { id: 'hormone', type: 'one', when: fertile, label: 'Нүүр, биеийн үс ихсэх, толгойн үс унах, жин огцом нэмэгдэх шинж байна уу?', opts: MARKED },
      { id: 'gyn', type: 'text', when: fertile, label: 'Эмэгтэйчүүдийн талаас зовиур, оношлогдсон өвчин байна уу? Эмэгтэйчүүдийн эмчид хамгийн сүүлд хэзээ үзүүлсэн бэ?' },
    ],
  },
  {
    id: 'photos',
    title: 'Зураг',
    ask: [
      { id: 'noPhoto', type: 'check', when: (a) => (a.where ?? []).includes('private') && !privateOnly(a), label: 'Асуудал нууц эрхтэн орчимд байгаа тул зураг оруулахгүй.' },
    ],
  },
]);

export const TEXT_MAX = 800;
export const NAME_MAX = 80;
export const AGE_MAX = 110;
export const QUESTIONS = Object.freeze(STEPS.flatMap((s) => s.ask));

/* ---------- Зургийн заавар ---------- */
export const PHOTO_SETS = Object.freeze([
  { id: 'wide', title: 'Ерөнхий', text: 'Биеийн аль хэсэгт байгааг харуулна.' },
  { id: 'close', title: 'Ойрын', text: 'Асуудалтай хэсгийг ойроос, тод авна.' },
  { id: 'side', title: 'Харьцуулах', text: 'Эрүүл арьстай нь хамт харуулна.' },
]);
export const FACE_SET = 'Нүүрний асуудалд урдаас, зүүн талаас, баруун талаас 3 зураг авна.';
export const PHOTO_GUIDE = Object.freeze([
  'Өдрийн гэрэлд, цонхны дэргэд, гэрэл урдаас тусгаж авна. Сүүдэр, гялбаагүй байх ёстой.',
  'Ард нь нэг өнгийн хана, даавуу байвал тод харагдана.',
  'Будалт, тосоо арилгаж, үсээ боож, зүүлт, ээмгээ авна. Арьсаа үрж, шахахгүй.',
  'Дэлгэц дээр дарж фокуслана. Бүдэг гарвал утсаа бага зэрэг холдуулна.',
  'Шүүлтүүр, гоо сайхны горим, засвар хэрэглэхгүй.',
  'Мэнгэ, толбоны хажууд шугам эсвэл зоос тавьж хэмжээг нь харуулна.',
  'Хүрэхэд хэцүү газрыг итгэлтэй хүнээрээ авахуулна.',
  'Зурагт өөр хүн, бичиг баримт оруулахгүй.',
  NO_PRIVATE,
]);

/* ---------- Шалгалт ---------- */
const optOf = (q, id) => q.opts.find((o) => o[0] === id);
const letters = (s) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
/** Бичвэр: удирдах, үл харагдах (чиглэл эргүүлэх), тал нь тасарсан тэмдэгтгүй, илүү хоосон зай, мөргүй */
const tidy = (v) => v.normalize('NFC').replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff\p{Cs}]/gu, '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const NAME = /^\p{L}[\p{L}\p{M} .'’-]*$/u;

/** Нэг хариулт → { value, error }: value = undefined бол хариулаагүй; error = хэрэглэгчид харуулах бичвэр */
function read(q, raw) {
  const none = (error) => ({ value: undefined, error: q.req ? error : '' });
  if (q.type === 'check') return raw === true ? { value: true, error: '' } : none('Үргэлжлүүлэхийн тулд чагтална уу.');
  if (q.type === 'one') return typeof raw === 'string' && optOf(q, raw) ? { value: raw, error: '' } : none('Нэгийг нь сонгоно уу.');
  if (q.type === 'many') {
    const picked = Array.isArray(raw) ? q.opts.filter((o) => raw.includes(o[0])) : [];
    if (!picked.length) return none('Дор хаяж нэгийг сонгоно уу.');
    // «Үгүй» гэсэн хариулт бусадтай хамт ирвэл шинж тэмдгийг нь үлдээнэ: анхааруулга алдагдахгүй
    const real = picked.filter((o) => !(o[2] && o[2].alone));
    const value = (real.length ? real : picked.slice(0, 1)).map((o) => o[0]);
    // Хуудас дээд тооноос илүүг сонгуулдаггүй; өөр замаар ирсэн бол аль хоёрыг нь гэдгийг таахгүй, асууна
    if (q.most && value.length > q.most) return { value: undefined, error: `Сонголт хэт олон байна: хамгийн ихдээ ${q.most}.` };
    return { value, error: '' };
  }
  if (q.type === 'age') {
    const n = typeof raw === 'string' && /^\s*\d{1,3}\s*$/.test(raw) ? Number(raw) : raw;
    if (Number.isInteger(n) && n >= 0 && n <= AGE_MAX) return { value: n, error: '' };
    return { value: undefined, error: `Насыг бүхэл тоогоор бичнэ үү (0–${AGE_MAX}).` };
  }
  const s = typeof raw === 'string' ? tidy(raw) : '';
  if (q.type === 'name') {
    const name = s.replace(/\n/g, ' ');
    if (!name) return none('Овог, нэрийг бичнэ үү.');
    if (name.length > NAME_MAX || !NAME.test(name) || letters(name) < 3 || /\p{L}{2}\.\p{L}/u.test(name)) return { value: undefined, error: 'Овог, нэрийг үсгээр бичнэ үү.' };
    return { value: name, error: '' };
  }
  if (letters(s) < 1) return none('Хариултаа бичнэ үү.');
  const max = q.max ?? TEXT_MAX;
  if (s.length > max) return { value: undefined, error: `Хариулт хэт урт байна (${s.length} тэмдэгт). ${max} тэмдэгтэд багтаана уу.` };
  return { value: s, error: '' };
}

const own = Object.prototype.hasOwnProperty;             // Object.hasOwn: iOS 15.4-өөс өмнө байхгүй
/** Алхам, асуулт одоогийн хариултаар гарах уу */
export const shows = (item, answers) => !item.when || Boolean(item.when(answers));

/**
 * Бүх хариултыг дараалуулан шалгана. Гарах ёсгүй асуултын (жишээ нь батга биш болгож өөрчилсөн) хариулт хаягдана: `when` нь зөвхөн
 * ӨМНӨХ асуултад тулгуурладаг тул нэг удаа явахад хангалттай.
 * @returns {{ answers: Record<string, unknown>, errors: { id: string, step: string, text: string }[], steps: string[] }}
 */
export function readAnswers(raw) {
  const given = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const answers = {};
  const errors = [];
  const steps = [];
  for (const step of STEPS) {
    if (!shows(step, answers)) continue;
    steps.push(step.id);
    for (const q of step.ask) {
      if (!shows(q, answers)) continue;
      const { value, error } = read(q, own.call(given, q.id) ? given[q.id] : undefined);
      if (value !== undefined) answers[q.id] = value;
      if (error) errors.push({ id: q.id, step: step.id, text: error });
    }
  }
  return { answers, errors, steps };
}

/** Зураг хангалттай юу. @param {{ skin: number, label: number }} count @returns {string} хэрэглэгчид харуулах алдаа, зүгээр бол '' */
export function photoProblem(answers, count) {
  if (answers.noPhoto === true || privateOnly(answers) || count.skin >= PHOTO.min) return '';
  const other = (answers.where ?? []).includes('private');       // `noPhoto` нүд гарсан: оруулах, эсвэл чагтлах хоёрын аль нэг
  const text = count.skin ? `${other ? 'Биеийн өөр хэсгийн' : 'Арьсны'} зураг доод тал нь ${PHOTO.min} байх ёстой. Одоо ${count.skin} байна.`
    : `${other ? 'Биеийнхээ өөр хэсгийн' : 'Арьсныхаа'} зургийг оруулна уу (доод тал нь ${PHOTO.min}).`;
  return other ? `${text} Оруулахгүй бол дээрх нүдийг чагтална уу.` : text;
}

const picked = (q, answers) => (q.type === 'one' || q.type === 'many' ? [].concat(answers[q.id] ?? []).map((id) => optOf(q, id)).filter(Boolean) : []);
/** Сонголтын анхааруулгын код, үгүй бол '' */
export function alertOf(opt, answers) {
  const alert = opt[2] && opt[2].alert;
  return (typeof alert === 'function' ? alert(answers) : alert) || '';
}
/** Нэг асуултын хариултаас гарах анхааруулга (давхардалгүй, дарааллаараа) */
export const alertsFor = (q, answers) => [...new Set(picked(q, answers).map((o) => alertOf(o, answers)).filter(Boolean))];
/** Шалгагдсан хариултад байгаа яаралтай шинжүүдийн анхааруулга */
export const urgentAlerts = (answers) => [...new Set(QUESTIONS.flatMap((q) => alertsFor(q, answers)))].filter((a) => ALERTS[a].urgent);
export const isUrgent = (answers) => urgentAlerts(answers).length > 0;

/**
 * Эмчид харуулах мөрүүд: асуусан бичвэр + хариулт (дараа асуулт өөрчлөгдсөн ч тухайн үеийнх нь хэвээр үлдэнэ). Хариулаагүй
 * асуулт `a: []` хэвээр орно: асуугаагүй биш, хариулаагүй гэдэг нь эмчид харагдана.
 * @returns {{ title: string, rows: { q: string, a: string[], mark: boolean }[] }[]}
 */
export function rowsOf(answers) {
  return STEPS.filter((s) => shows(s, answers)).map((s) => ({
    title: s.title,
    rows: s.ask.filter((q) => shows(q, answers)).map((q) => {
      const v = answers[q.id];
      const opts = picked(q, answers);
      const urgent = alertsFor(q, answers).some((key) => ALERTS[key].urgent);
      const a = v === undefined ? [] : opts.length ? opts.map((o) => o[1]) : [v === true ? 'Тийм' : String(v)];
      return { q: q.label, a, mark: Boolean(q.mark && a.length) || urgent || opts.some((o) => Boolean(o[2] && o[2].mark)) };
    }),
  })).filter((s) => s.rows.length);
}
