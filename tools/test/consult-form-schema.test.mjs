// «Онлайн үзлэг»-ийн асуумжийн ганц эх (assets/js/consult-form-schema.js): хэнд ямар асуулт гарах, шалгалт, яаралтай шинж, эмчид очих мөр.
// Хөтөч, сервер хоёр ижил функцийг ашигладаг тул энд давсан дүрэм хоёуланд нь хүчинтэй. Бүх нэр, хариулт ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADULT, AGE_MAX, alertOf, ALERTS, alertsFor, FORM_VERSION, isUrgent, NAME_MAX, NO_PRIVATE, PHOTO, PHOTO_GUIDE, PHOTO_KINDS, photoProblem, privateOnly, QUESTIONS, readAnswers, rowsOf, shows,
  STEPS, TEXT_MAX, urgentAlerts,
} from '../../assets/js/consult-form-schema.js';

/** Бүрэн зөв бөглөсөн, тууралттай эрэгтэй */
const MAN = {
  terms: true, consent: true, who: 'self', age: '34', sex: 'male', signs: ['none'], complaint: ['rash'], story: 'Гарт улаан тууралт гарсан.', where: ['arm'],
  since: 'week', symptoms: ['itch'], treated: 'no', meds: 'no', allergy: 'no', illness: 'no',
};
/** Батгатай эмэгтэй */
const WOMAN = {
  ...MAN, age: 24, sex: 'female', pregnant: 'no', nursing: 'no', complaint: ['acne'], where: ['face'], acneSevere: 'no', acneMarks: ['spot'],
  careMorning: 'Угаалгын хөөс, нарны тос', careEvening: 'үгүй',
};
const ids = (r) => r.errors.map((e) => e.id);
const asked = (raw) => { const { answers } = readAnswers(raw); return STEPS.filter((s) => shows(s, answers)).flatMap((s) => s.ask.filter((q) => shows(q, answers)).map((q) => q.id)); };

test('бүтэц: асуултын код давтагдахгүй, сонголт бүр бичвэртэй, анхааруулга бүр тодорхойлогдсон', () => {
  assert.match(FORM_VERSION, /^\d{4}-\d{2}-\d{2}[a-z]$/);
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length);
  assert.deepEqual(PHOTO_KINDS, ['skin', 'label']);
  for (const q of QUESTIONS) {
    assert.ok(['check', 'one', 'many', 'text', 'name', 'age'].includes(q.type), q.id);
    assert.ok(q.label.length > 2 && q.label === q.label.trim(), q.id);
    // Дээд тоо: зөвхөн хэд хэдийг сонгодог асуултад, хүрэхэд нь хэлэх үгтэй
    if (q.most !== undefined) assert.ok(q.type === 'many' && Number.isInteger(q.most) && q.most >= 2 && q.most < q.opts.length && q.full.length > 10, q.id);
    if (q.type !== 'one' && q.type !== 'many') { assert.equal(q.opts, undefined, q.id); continue; }
    assert.equal(new Set(q.opts.map((o) => o[0])).size, q.opts.length, q.id);
    for (const opt of q.opts) {
      const [id, text, more] = opt;
      assert.match(id, /^[a-z][A-Za-z]*$/, q.id);
      assert.ok(text.length > 1, `${q.id}.${id}`);
      const keys = ['acne', 'mole', 'rash'].map((complaint) => alertOf(opt, { complaint: [complaint] })).filter(Boolean);
      if (more && more.alert) assert.ok(keys.length && keys.every((k) => ALERTS[k]), `${q.id}.${id}`); else assert.deepEqual(keys, []);
      if (more && more.alone) assert.equal(q.type, 'many', `${q.id}.${id}`);
    }
  }
  for (const a of Object.values(ALERTS)) assert.ok(a.text.length > 20 && typeof a.urgent === 'boolean' && (!a.call || a.text.includes(a.call)));
});

test('бүрэн бөглөсөн асуумж алдаагүй; нас тоо болно; сервер, хөтөч ижил хариулт авна', () => {
  for (const raw of [MAN, WOMAN]) {
    const r = readAnswers(raw);
    assert.deepEqual(r.errors, []);
    // Хоёр дахь удаа шалгахад (сервер) өөрчлөгдөхгүй
    assert.deepEqual(readAnswers(JSON.parse(JSON.stringify(r.answers))), r);
  }
  assert.equal(readAnswers(MAN).answers.age, 34);
});

test('хоосон, буруу хэлбэрийн өгөгдөл: шидэхгүй, заавал асуулт бүрт алдаа', () => {
  for (const raw of [undefined, null, 'x', 7, [], {}]) {
    const r = readAnswers(raw);
    assert.deepEqual(r.answers, {});
    assert.deepEqual(ids(r).slice(0, 5), ['terms', 'consent', 'who', 'age', 'sex']);
  }
  const bad = readAnswers({ ...MAN, terms: 'true', who: ['self'], age: {}, sex: 'male ', signs: 'none', complaint: 5, story: { a: 1 }, where: [], symptoms: ['zzz'], treated: '__proto__' });
  assert.deepEqual(ids(bad), ['terms', 'who', 'age', 'sex', 'complaint', 'symptoms', 'where', 'signs', 'treated']);
  assert.equal('story' in bad.answers, false, 'заавал биш асуултын буруу хэлбэрийн хариулт алдаа биш, хадгалагдахгүй');
  assert.deepEqual(ids(readAnswers(JSON.parse('{"__proto__":{"terms":true}}'))).slice(0, 1), ['terms']);
});

test('«Юу зовоож байна вэ?»: арьсны энгийн асуултаар эхэлж, яаралтай шинжийн шалгалт алхмын төгсгөлд; мөр нь нэмэгдээгүй', () => {
  const skin = STEPS.find((s) => s.id === 'skin');
  const order = skin.ask.map((q) => q.id);
  assert.deepEqual(order, ['complaint', 'complaintOther', 'symptoms', 'where', 'since', 'story', 'trigger', 'trend', 'impact', 'question', 'signs']);
  // `alert` функц зөвхөн ӨМНӨХ хариултад тулгуурлана: мэнгэний анхааруулга зовиураас хамаардаг
  assert.ok(order.indexOf('complaint') < order.indexOf('symptoms') && order.indexOf('complaint') < order.indexOf('trend'));
  const signs = skin.ask.at(-1);
  assert.deepEqual(signs.opts.map((o) => o[0]), ['swelling', 'peeling', 'fever', 'mole', 'none']);
  assert.ok(signs.req && signs.hint.includes('«Аль нь ч үгүй»'));
  // Хөнгөн шинжээс нь эхэлнэ; шинэ хоёр сонголт хүчинтэй хариулт, анхааруулга төрүүлэхгүй
  const symptoms = skin.ask.find((q) => q.id === 'symptoms');
  assert.deepEqual(symptoms.opts.map((o) => o[0]), ['itch', 'red', 'flake', 'burn', 'pain', 'swell', 'blister', 'ooze', 'bleed', 'none']);
  const r = readAnswers({ ...MAN, symptoms: ['red', 'swell'] });
  assert.deepEqual([r.errors, r.answers.symptoms, isUrgent(r.answers)], [[], ['red', 'swell'], false]);
  assert.deepEqual(rowsOf(r.answers).find((s) => s.title === skin.title).rows.find((x) => x.q === symptoms.label).a, ['Улайна', 'Хавдана']);
});

test('нас: бүхэл, 0–110', () => {
  for (const ok of [0, 17, 110, '7', ' 42 ']) assert.equal(readAnswers({ age: ok }).answers.age, Number(ok));
  for (const bad of [-1, AGE_MAX + 1, 3.5, NaN, '', '3.5', '1e1', 'арав', '0x10', null, [30], true]) assert.equal(readAnswers({ age: bad }).answers.age, undefined, String(bad));
});

test('18 нас хүрээгүй: эцэг эхийн 3 асуулт заавал; насанд хүрсэн бол гарахгүй', () => {
  const child = readAnswers({ ...MAN, who: 'other', whoName: 'Зохиомол Хүүхэд', age: ADULT - 1 });
  assert.deepEqual(ids(child), ['guardian', 'relation', 'guardianOk']);
  assert.deepEqual(readAnswers({ ...MAN, who: 'other', whoName: 'Зохиомол Хүүхэд', age: 9, guardian: 'Зохиомол Ээж', relation: 'mother', guardianOk: true }).errors, []);
  assert.ok(!asked(MAN).includes('guardian'));
  // Нас бичээгүй байхад гарахгүй
  assert.ok(!asked({ who: 'self' }).includes('guardian'));
});

test('жирэмслэлтийн асуулт: зөвхөн 12–55 насны эмэгтэйд', () => {
  for (const [sex, age, shown] of [['female', 11, false], ['female', 12, true], ['female', 55, true], ['female', 56, false], ['male', 30, false]]) {
    assert.equal(asked({ ...WOMAN, sex, age }).includes('pregnant'), shown, `${sex} ${age}`);
    assert.equal(asked({ ...WOMAN, sex, age }).includes('cycle'), shown, `${sex} ${age}`);
  }
  // Жирэмсэн гэж хариулсан: жирэмслэх төлөвлөгөө, сарын тэмдгийг асуухгүй; хөхүүл, дааврын асуулт хэвээр
  const PLAN = ['planning', 'cycle', 'cycleAcne'];
  for (const [pregnant, shown] of [['yes', false], ['no', true], ['unknown', true]]) {
    const list = asked({ ...WOMAN, pregnant });
    assert.deepEqual(PLAN.map((id) => list.includes(id)), PLAN.map(() => shown), pregnant);
    assert.ok(list.includes('nursing') && list.includes('hormone') && list.includes('gyn'), pregnant);
  }
  assert.equal(readAnswers({ ...WOMAN, pregnant: 'yes', planning: 'yes' }).answers.planning, undefined);
});

test('батганы алхам зөвхөн батгатай хүнд; өөрчилбөл хариулт нь хаягдана', () => {
  assert.ok(readAnswers(WOMAN).steps.includes('acne') && !asked(WOMAN).includes('care'));
  const r = readAnswers({ ...WOMAN, complaint: ['rash'] });
  assert.ok(!r.steps.includes('acne') && r.answers.acneMarks === undefined && r.answers.careMorning === undefined);
  assert.deepEqual(r.errors, []);
  assert.ok(asked({ ...WOMAN, complaint: ['rash'] }).includes('care'));
});

test('гол зовиур: хоёр хүртэл; аль нэг нь батга бол батганы алхам, аль нэг нь мэнгэ бол анхааруулга; «Бусад» гэвэл юу болохыг бичнэ', () => {
  const q = QUESTIONS.find((x) => x.id === 'complaint');
  assert.deepEqual([q.type, q.most, q.req, q.opts.length, q.hint], ['many', 2, true, 9, 'Хоёр хүртэлийг сонгож болно.']);
  // Хоёр зовиур: жагсаалтын дарааллаар, давхардал, үл мэдэгдэх код хаягдана; батганы алхам гарна
  const two = readAnswers({ ...WOMAN, complaint: ['scar', 'acne', 'acne', 'zzz'] });
  assert.deepEqual([two.errors, two.answers.complaint, two.steps.includes('acne'), asked({ ...WOMAN, complaint: ['scar', 'acne'] }).includes('care')], [[], ['acne', 'scar'], true, false]);
  assert.deepEqual(rowsOf(two.answers).flatMap((s) => s.rows).find((r) => r.q === q.label).a, ['Батга', 'Сорви']);
  // Гурав: аль хоёрыг нь гэдгийг таахгүй, асууна. Өмнөх хувилбарын хэлбэр (нэг мөр) хүчингүй
  const three = readAnswers({ ...WOMAN, complaint: ['acne', 'scar', 'mole'] });
  assert.deepEqual([ids(three), three.answers.complaint, three.steps.includes('acne')], [['complaint'], undefined, false]);
  assert.match(three.errors[0].text, /хамгийн ихдээ 2/);
  assert.deepEqual(ids(readAnswers({ ...MAN, complaint: 'rash' })), ['complaint']);
  // Хоёрын нэг нь мэнгэ: цус гарахад анхааруулна
  assert.deepEqual(urgentAlerts(readAnswers({ ...WOMAN, complaint: ['acne', 'mole'], symptoms: ['bleed'] }).answers), ['mole']);
  // «Бусад»: юу болохыг заавал бичнэ; «Бусад» биш бол бичсэн нь хаягдана
  assert.deepEqual(ids(readAnswers({ ...MAN, complaint: ['other'] })), ['complaintOther']);
  const other = readAnswers({ ...MAN, complaint: ['rash', 'other'], complaintOther: '  Үү  ' });
  assert.deepEqual([other.errors, other.answers.complaintOther], [[], 'Үү']);
  const rows = rowsOf(other.answers).find((s) => s.title === 'Юу зовоож байна вэ?').rows.slice(0, 2);
  assert.deepEqual(rows.map((r) => [r.q, r.a]), [[q.label, ['Тууралт, харшил', 'Бусад']], ['Бусад зовиураа бичнэ үү', ['Үү']]]);
  assert.equal(readAnswers({ ...MAN, complaintOther: 'Үү' }).answers.complaintOther, undefined);
  assert.ok(!asked(MAN).includes('complaintOther') && asked({ ...MAN, complaint: ['other'] }).includes('complaintOther'));
});

test('үргэлжлэл асуулт: «Тийм» гэвэл заавал, «Үгүй» болговол хаягдана', () => {
  assert.deepEqual(ids(readAnswers({ ...MAN, treated: 'yes', meds: 'yes', allergy: 'yes', illness: 'yes' })), ['treatedHow', 'medsWhat', 'allergyWhat', 'illnessWhat']);
  assert.equal(readAnswers({ ...MAN, allergyWhat: 'Пенициллин' }).answers.allergyWhat, undefined);
  assert.ok(!asked({ ...WOMAN, acneTried: ['nothing'] }).includes('acneTriedHow') && asked({ ...WOMAN, acneTried: ['bpo'] }).includes('acneTriedHow'));
});

test('«Аль нь ч үгүй» бусадтай хамт ирвэл шинж тэмдэг нь үлдэнэ: анхааруулга алдагдахгүй', () => {
  const { answers } = readAnswers({ ...MAN, signs: ['none', 'swelling', 'swelling', 'zzz'] });
  assert.deepEqual(answers.signs, ['swelling']);
  assert.ok(isUrgent(answers));
});

test('яаралтай: 4 шинж, батганы хүнд хэлбэр; нууц хэсэг яаралтай биш', () => {
  const q = (id) => QUESTIONS.find((x) => x.id === id);
  for (const s of ['swelling', 'peeling', 'fever', 'mole']) assert.ok(isUrgent(readAnswers({ ...MAN, signs: [s] }).answers), s);
  assert.deepEqual(alertsFor(q('signs'), { signs: ['swelling', 'fever', 'mole'] }), ['emergency', 'mole']);
  assert.ok(isUrgent(readAnswers({ ...WOMAN, acneSevere: 'yes' }).answers));
  assert.ok(!isUrgent(readAnswers({ ...MAN, where: ['private'] }).answers));
  assert.deepEqual(alertsFor(q('where'), { where: ['private'] }), ['private']);
  assert.ok(!isUrgent(readAnswers(MAN).answers) && !isUrgent({}));
  assert.match(ALERTS.emergency.text, /103/);
});

test('мэнгээр хандсан хүний цус гарах, тархах шинж: «Аль нь ч үгүй» гэсэн ч яаралтай; өөр зовиурт биш', () => {
  const q = (id) => QUESTIONS.find((x) => x.id === id);
  const bleed = { signs: ['none'], symptoms: ['itch', 'bleed'] };
  const worse = { signs: ['none'], symptoms: ['none'], trend: 'worse' };
  for (const more of [bleed, worse]) {
    const { answers } = readAnswers({ ...MAN, complaint: ['mole'], ...more });
    assert.deepEqual(urgentAlerts(answers), ['mole'], JSON.stringify(more));
    const mark = rowsOf(answers).flatMap((s) => s.rows).filter((r) => r.mark).map((r) => r.q);
    assert.ok(mark.includes(q(more.trend ? 'trend' : 'symptoms').label), JSON.stringify(mark));
    const other = readAnswers({ ...MAN, complaint: ['rash'], ...more }).answers;
    assert.ok(!isUrgent(other) && !rowsOf(other).flatMap((s) => s.rows).some((r) => r.mark && r.q === q('symptoms').label));
  }
  const same = readAnswers({ ...MAN, complaint: ['mole'], signs: ['none'], symptoms: ['none'], trend: 'same' }).answers;
  assert.ok(!isUrgent(same));
  assert.deepEqual(urgentAlerts(readAnswers({ ...MAN, complaint: ['mole'], signs: ['mole'], symptoms: ['bleed'], trend: 'worse' }).answers), ['mole'], 'нэг л удаа');
});

test('арьсны асуудлаа бичих асуулт: эзэмшигчийн үгээр, заавал биш; бичээгүй бол алдаагүй, эмчид «хариулаагүй» мөр болж очно', () => {
  const q = QUESTIONS.find((x) => x.id === 'story');
  assert.deepEqual([Boolean(q.req), q.label, q.max], [false, 'Арьсны асуудлынхаа талаар дэлгэрэнгүй бичнэ үү', 1500]);
  const { story: _, ...silent } = MAN;
  const r = readAnswers(silent);
  assert.deepEqual([r.errors, 'story' in r.answers], [[], false]);
  const row = (answers) => rowsOf(answers).flatMap((s) => s.rows).find((x) => x.q === q.label);
  assert.deepEqual(row(r.answers), { q: q.label, a: [], mark: false });
  assert.deepEqual(row(readAnswers(MAN).answers).a, [MAN.story]);
});

test('бичвэр: зай, мөр, үл харагдах тэмдэгт цэвэрлэгдэнэ; хэт урт бол алдаа (таслахгүй)', () => {
  const story = (s) => readAnswers({ ...MAN, story: s });
  assert.equal(story('  Нэг\t\tхоёр \r\n\r\n\r\n\r\n гурав\u0000 ').answers.story, 'Нэг хоёр\n\nгурав');
  assert.equal(story('а\u202eб\u200bв\ufeffг\u2066д').answers.story, 'абвгд');
  assert.equal(story('тал нь \ud83d тасарсан').answers.story, 'тал нь тасарсан');
  assert.equal(story('бүтэн 👍 зураг').answers.story, 'бүтэн 👍 зураг');
  // Заавал биш асуулт (эзэмшигч 2026-12-30): хоосон, утгагүй бичвэр алдаа биш, хариулт болж хадгалагдахгүй
  for (const empty of ['', '   ', '...', '-', '\u200b', '👍']) { const r = story(empty); assert.deepEqual([ids(r), 'story' in r.answers], [[], false], JSON.stringify(empty)); }
  // Заавал асуултад («Бусад» гэсэн хүний бичих талбар) хоосон, утгагүй бичвэр алдаа хэвээр
  for (const empty of ['', '   ', '...', '-', '\u200b', '👍']) assert.deepEqual(ids(readAnswers({ ...MAN, complaint: ['other'], complaintOther: empty })), ['complaintOther'], JSON.stringify(empty));
  assert.deepEqual(story('а'.repeat(1500)).errors, []);
  assert.equal(story('а'.repeat(1720)).errors[0].text, 'Хариулт хэт урт байна (1720 тэмдэгт). 1500 тэмдэгтэд багтаана уу.');
  // Заавал биш асуултад ч хэт урт бичвэр чимээгүй алга болохгүй
  assert.deepEqual(ids(readAnswers({ ...MAN, trigger: 'а'.repeat(TEXT_MAX + 1) })), ['trigger']);
  assert.deepEqual(readAnswers({ ...MAN, trigger: '  ' }).errors, []);
});

test('бичвэр цэвэрлэх нь урт, эвгүй оролтод ч хурдан', () => {
  const t = Date.now();
  for (const x of ['\ufeff'.repeat(200_000), ' \n'.repeat(100_000), '\u200b '.repeat(100_000), '\u0000'.repeat(200_000)]) readAnswers({ ...MAN, story: `${x}а` });
  assert.ok(Date.now() - t < 2000);
});

test('нэр: үсгээр; тоо, холбоос, хэт урт бол алдаа', () => {
  const name = (whoName) => readAnswers({ ...MAN, who: 'other', whoName });
  for (const ok of ['Бат Болд', 'Б.Болд', 'Bat-Erdene Bold', 'О’Нил Анна']) assert.deepEqual(name(ok).errors, [], ok);
  for (const bad of ['', 'Б', '99112233', 'example.com', 'Бат <b>', 'а'.repeat(NAME_MAX + 1), 'Бат\u0000//', 7]) assert.deepEqual(ids(name(bad)), ['whoName'], String(bad));
});

test('зураг: доод тал нь 2; зөвхөн нууц эрхтэн орчим бол огт асуухгүй, өөр хэсэгтэй хамт бол оруулах, эсвэл чагтлах хоёрын аль нэг', () => {
  const of = (more, skin, label = 0) => photoProblem(readAnswers({ ...MAN, ...more }).answers, { skin, label });
  assert.equal(of({}, 0, 3), 'Арьсныхаа зургийг оруулна уу (доод тал нь 2).');
  assert.equal(of({}, 1), 'Арьсны зураг доод тал нь 2 байх ёстой. Одоо 1 байна.');
  assert.equal(of({}, PHOTO.min), '');
  // Нууц эрхтэн орчим л
  assert.deepEqual([of({ where: ['private'] }, 0), of({ where: ['private'] }, 1)], ['', '']);
  assert.ok(!asked({ ...MAN, where: ['private'] }).includes('noPhoto') && !asked(MAN).includes('noPhoto'));
  // Өөр хэсэгтэй хамт
  const both = { where: ['arm', 'private'] };
  assert.ok(asked({ ...MAN, ...both }).includes('noPhoto'));
  assert.equal(of(both, 0), 'Биеийнхээ өөр хэсгийн зургийг оруулна уу (доод тал нь 2). Оруулахгүй бол дээрх нүдийг чагтална уу.');
  assert.equal(of(both, 1), 'Биеийн өөр хэсгийн зураг доод тал нь 2 байх ёстой. Одоо 1 байна. Оруулахгүй бол дээрх нүдийг чагтална уу.');
  assert.deepEqual([of({ ...both, noPhoto: true }, 0), of(both, 2)], ['', '']);
  // Нүд нь гараагүй хүн чагтыг өөрөө нэмж илгээсэн: хүчингүй
  assert.notEqual(of({ noPhoto: true }, 0), '');
  assert.deepEqual([{}, { where: [] }, { where: 'private' }, { where: ['private', 'arm'] }, { where: ['private'] }].map(privateOnly), [false, false, false, false, true]);
  assert.ok(ALERTS.private.text.startsWith(NO_PRIVATE) && PHOTO_GUIDE.includes(NO_PRIVATE));
});

test('эмчид очих мөр: асуусан бүх асуулт, хариулаагүй нь хоосон, анхаарах нь тэмдэгтэй', () => {
  const rows = rowsOf(readAnswers({ ...WOMAN, pregnant: 'unknown', allergy: 'yes', allergyWhat: 'Пенициллин', signs: ['mole'] }).answers);
  const all = rows.flatMap((s) => s.rows);
  const of = (label) => all.find((r) => r.q === QUESTIONS.find((q) => q.id === label).label);
  assert.deepEqual(rows.map((s) => s.title), STEPS.filter((s) => s.id !== 'photos').map((s) => s.title));
  assert.deepEqual(of('pregnant'), { q: 'Жирэмсэн үү?', a: ['Мэдэхгүй'], mark: true });
  assert.deepEqual(of('allergyWhat').a, ['Пенициллин']);
  assert.ok(of('allergy').mark && of('signs').mark && !of('nursing').mark && !of('sex').mark);
  assert.deepEqual(of('trigger'), { q: QUESTIONS.find((q) => q.id === 'trigger').label, a: [], mark: false });
  assert.deepEqual(of('age').a, ['24']);
  assert.deepEqual(of('terms').a, ['Тийм']);
  // Нууц хэсгийн тэмдэглэгээ зурагтай алхамд үлдэнэ
  const last = (where) => rowsOf(readAnswers({ ...MAN, where, noPhoto: true }).answers).at(-1);
  assert.deepEqual(last(['arm', 'private']).rows.map((r) => r.a), [['Тийм']]);
  assert.notEqual(last(['private']).title, 'Зураг');
});
