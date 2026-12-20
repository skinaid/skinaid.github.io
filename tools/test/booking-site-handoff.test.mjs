// Сайтын захиалгын виджет × Messenger-ийн «сул өдөр → сайт» холбоос (?ub_service=<uuid>&day=YYYY-MM-DD). Холбоос юу ч барихгүй:
// виджет үйлчилгээ, өдрийг каталог / мужтай тулгаж, тэр өдрийн сул цагийг ДАХИН татаж ХАТУУ шалгасны дараа л өдрийг сонгоно (цаг
// сонгохгүй, илгээхгүй). Хуучирсан / буруу / эргэлзээтэй үед тодорхой мэдэгдэнэ, өөр өдөр чимээгүй сонгохгүй. Ердийн зочин хуучнаараа
// (booking-live-availability.test.mjs өөрчлөгдөөгүй). JSDOM, хуурамч fetch — сүлжээгүй.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const html = read('index.html');
const widget = read('assets/js/booking.js').replace(/^import .+;$/gm, '');
const staff = read('assets/js/booking-staff.js').replace(/^export /gm, '');
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

const SID = '11111111-1111-4111-8111-111111111111';
const SID2 = '22222222-2222-4222-8222-222222222222';
const DOC1 = 'dddddddd-0000-4000-8000-000000000001';
const DOC2 = 'dddddddd-0000-4000-8000-000000000002';
const NOW0 = Date.parse('2026-12-05T01:00:00Z');   // УБ 09:00, Бямба (өнөөдөр 12-05; энэ долоо хоногийн Даваа 11-30)
const DAY = 86400000;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data, headers: new Headers() });
const slot = (date, label, dur = 30) => {
  const t = Date.parse(`${date}T${label}:00+08:00`);
  return { start: new Date(t).toISOString(), end: new Date(t + dur * 60000).toISOString(), label };
};

/**
 * UB Beauty-ийн гэрээтэй ижил хариу (route.ts): асуусан өдөр БҮР, цаг бүр start/end/label, таних талбар. `labels(date, doctorId)` —
 * тэр өдрийн цагууд; UB «одоогоос өмнөх цагийг өгдөггүй» (`pastOk` — хуучирсан хариуг дуурайх үед л үлдээнэ)
 */
function contract(url, labels, now, { pastOk = false } = {}) {
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const doc = url.searchParams.get('doctor_id');
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days.push({ date: d, slots: (labels(d, doc) || []).map((l) => slot(d, l)).filter((s) => pastOk || Date.parse(s.start) >= now()) });
  }
  return { service_id: url.searchParams.get('service_id'), doctor_id: doc ? doc.toLowerCase() : null, duration_min: 30, timezone: 'Asia/Ulaanbaatar', days };
}

/**
 * Хуудас ачаална (виджет шууд эхэлнэ). `handler(url, base, p)` — /availability-ийн хариу (base() = гэрээтэй хариу); `now0` — эхлэх мөч
 */
async function page(t, { query = '', doctors = [{ id: DOC1, name: 'Эмч Нэг' }], services = 2, labels = () => ['10:00', '14:00'], handler = null, now0 = NOW0 } = {}) {
  const dom = new JSDOM(html, { url: `https://example.test/${query}#contact`, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  let now = now0;
  w.Date.now = () => now;
  w.matchMedia = () => ({ matches: true });
  const timers = new Map();
  w.setInterval = (fn, ms) => { timers.set(ms, fn); return ms; };
  const svcList = [{ id: SID, name: 'Арьсны үзлэг', duration_min: 30, price: 50000 }, { id: SID2, name: 'Лазер', duration_min: 30, price: 90000 }].slice(0, services);
  const st = { labels, reads: [], methods: [], handler, docs: doctors };
  w.fetch = async (raw, options) => {
    const url = new URL(raw);
    st.methods.push(options.method);
    assert.equal(options.method, 'GET', 'виджет энэ урсгалд юу ч илгээх ёсгүй');
    if (url.pathname.endsWith('/clinic')) return reply({ channel: { horizon_days: 30 } });
    if (url.pathname.endsWith('/services')) return reply({ services: svcList });
    if (url.pathname.endsWith('/doctors')) return reply({ doctor_required: st.docs.length > 0, doctors: st.docs });
    assert.ok(url.pathname.endsWith('/availability'));
    assert.equal(options.cache, 'no-store');
    st.reads.push({ sid: url.searchParams.get('service_id'), doc: url.searchParams.get('doctor_id'), from: url.searchParams.get('from'), to: url.searchParams.get('to') });
    const base = (opt) => reply(contract(url, st.labels, () => now, opt));
    if (st.handler) return st.handler(url, base, { advance: (ms) => { now += ms; }, now: () => now });
    return base();
  };
  const replaced = [];
  const orig = w.history.replaceState.bind(w.history);
  w.history.replaceState = (...a) => { replaced.push(a[2]); return orig(...a); };
  w.eval("const API_BASE='https://example.test/web', PUBLISHABLE_KEY='pk_test_widget';\n" + staff + '\n' + widget);
  await flush();
  return {
    w, d, st, replaced,
    advance: (ms) => { now += ms; },
    now: () => now,
    tick: () => timers.get(30000)(),
    day: () => d.querySelector('input[name="ub-day"]:checked')?.value ?? null,
    slotChecked: () => d.querySelector('input[name="ub-slot"]:checked'),
    slots: () => [...d.querySelectorAll('.ub__slot')].map((l) => l.textContent.trim()),
    alert: () => d.querySelector('#ub-alert').textContent.trim(),
    alertHidden: () => d.querySelector('#ub-alert').hidden || !d.querySelector('#ub-alert').textContent.trim(),
    service: () => d.querySelector('#ub-service').value,
    pick(sel, value) {
      const el = d.querySelector(sel);
      el.value = value;
      el.dispatchEvent(new w.Event('change', { bubbles: true }));
    },
  };
}
const q = (sid, day, extra = '') => `?ub_service=${encodeURIComponent(sid)}&day=${encodeURIComponent(day)}&utm_source=messenger${extra}`;
const noReservationClaim = (p) => assert.doesNotMatch(p.d.querySelector('#ubForm').textContent, /захиалагдлаа|баталгаажлаа|цаг тань баригдсан|таны цаг/i);

test('зөв холбоос: URL-ээс арилгана (utm, hash хэвээр); тэр өдрийн сул цагийг ДАХИН татаж шалгаад өдрийг сонгоно — цаг сонгохгүй, юу ч илгээхгүй', async (t) => {
  const p = await page(t, { query: q(SID, '2026-12-10') });
  assert.equal(p.service(), SID);
  assert.deepEqual(p.replaced, ['/?utm_source=messenger#contact']);
  assert.equal(p.w.location.search, '?utm_source=messenger');
  assert.equal(p.w.location.hash, '#contact');
  // Ачааллын дараах шинэ хүсэлт (no-store), тэр өдрийг хамарсан
  assert.equal(p.st.reads.length, 1);
  const r = p.st.reads[0];
  assert.deepEqual([r.sid, r.doc], [SID, DOC1]);
  assert.ok(r.from <= '2026-12-10' && '2026-12-10' <= r.to, JSON.stringify(r));
  assert.equal(p.day(), '2026-12-10', 'өмнөх өдрүүд сул цагтай ч холбоосын өдөр');
  assert.equal(p.slotChecked(), null, 'цаг автоматаар сонгогдсон');
  assert.deepEqual(p.slots(), ['10:00', '14:00']);
  assert.equal(p.d.querySelector('#ub-summary').hidden, true);
  assert.ok(p.alertHidden());
  assert.match(p.d.querySelector('#ub-status').textContent, /12-р сарын 10.*2 сул цаг\. Цагаа сонгоно уу/);
  assert.ok(p.st.methods.every((m) => m === 'GET'));
  noReservationClaim(p);
  // Том үсгээр бичсэн UUID ч таарна (UB service_id том жижиг үсэг хамаагүй)
  const u = await page(t, { query: q(SID.toUpperCase(), '2026-12-10') });
  assert.equal(u.day(), '2026-12-10');
});

test('холбоосын өдөр эхний 2 долоо хоногоос хойш: тэр мужийг нээж шалгана; эхний муж хоосон байсан ч өөр муж руу автоматаар үсрэхгүй', async (t) => {
  const p = await page(t, { query: q(SID, '2026-12-22') });
  assert.equal(p.st.reads.length, 1);
  assert.deepEqual([p.st.reads[0].from, p.st.reads[0].to], ['2026-12-21', '2027-01-03']);
  assert.equal(p.day(), '2026-12-22');
  // Холбоосын мужид сул цаг байхгүй (бусад мужид бий) — өөр мужийн өдрийг сонгохгүй, тодорхой мэдэгдэнэ
  const e = await page(t, { query: q(SID, '2026-12-08'), labels: (d) => (d >= '2026-12-14' ? ['10:00'] : []) });
  assert.equal(e.st.reads.length, 1, 'дараагийн муж руу автоматаар шилжсэн');
  assert.equal(e.day(), null);
  assert.match(e.alert(), /Messenger-ээс сонгосон өдөр \(12-р сарын 8 .*\) одоо сул цаггүй болсон байна/);
});

test('сул цаггүй болсон өдөр: тодорхой мэдэгдэл, өөр өдөр СОНГОХГҮЙ; 30 с-ийн шинэчлэлт ч сонгохгүй; үйлчлүүлэгч өөр өдөр сонгоход мэдэгдэл арилна', async (t) => {
  const p = await page(t, { query: q(SID, '2026-12-10'), labels: (d) => (d === '2026-12-10' ? [] : ['10:00']) });
  assert.equal(p.day(), null);
  assert.match(p.alert(), /одоо сул цаггүй болсон байна\. Доорх хуанлиас өөр өдөр сонгоно уу/);
  assert.equal(p.slotChecked(), null);
  p.advance(30000);
  await p.tick();
  await flush();
  assert.equal(p.st.reads.length, 2, 'шинэчлэлт явсан');
  assert.equal(p.day(), null, 'шинэчлэлт өдөр сонгосон');
  // Үйлчлүүлэгч өөрөө өдөр сонгоно → мэдэгдэл арилна, сонголт хэвээр
  const input = p.d.querySelector('input[name="ub-day"][value="2026-12-11"]');
  input.checked = true;
  input.dispatchEvent(new p.w.Event('change', { bubbles: true }));
  assert.equal(p.day(), '2026-12-11');
  assert.ok(p.alertHidden(), p.alert());
});

const TWO = [{ id: DOC1, name: 'Эмч Нэг' }, { id: DOC2, name: 'Эмч Хоёр' }];
const json = async (r) => (await r).json();
/** Гэрээтэй хариуг өөрчлөх handler */
const mutate = (fn, opt) => async (url, base) => { const j = await json(base(opt)); fn(j, url); return reply(j); };

test('хэсэгчилсэн хариу («Аль нь ч болно», нэг эмчийн хүсэлт унасан) → «шалгаж чадсангүй» + «Дахин ачаалах»; дахин ачаалахад бүрэн бол өдрийг сонгож мэдэгдэл арилна', async (t) => {
  let fail = true;
  const p = await page(t, { query: q(SID, '2026-12-10'), doctors: TWO, handler: (url, base) => (fail && url.searchParams.get('doctor_id') === DOC2 ? reply({ error: { code: 'INTERNAL', message: 'x' } }, 500) : base()) });
  assert.equal(p.st.reads.length, 2);
  assert.equal(p.day(), null);
  assert.equal(p.slotChecked(), null);
  assert.match(p.alert(), /Сонгосон өдрийн \(12-р сарын 10 .*\) сул цагийг бүрэн шалгаж чадсангүй/);
  const btn = p.d.querySelector('#ub-alert [data-ub-reload]');
  assert.ok(btn, '«Дахин ачаалах» товч');
  // 30 с-ийн шинэчлэлт (холбоосын шалгалтгүй) өдөр сонгохгүй
  p.advance(30000);
  await p.tick();
  await flush();
  assert.equal(p.day(), null);
  fail = false;
  p.d.querySelector('#ub-alert [data-ub-reload]').click();
  await flush();
  assert.equal(p.day(), '2026-12-10');
  assert.ok(p.alertHidden(), p.alert());
  assert.equal(p.slotChecked(), null);
  noReservationClaim(p);
});

test('эргэлзээтэй хариу (таних талбар, өдөр бүр, start/end/label, эхэлсэн цаг) → өдөр сонгохгүй, «шалгаж чадсангүй»; ердийн хуанли харагдсаар', async (t) => {
  const cases = {
    'doctor_id алга': mutate((j) => { delete j.doctor_id; }),
    'шүүлттэй хүсэлтэд doctor_id null': mutate((j) => { j.doctor_id = null; }),
    'doctor_id өөр': mutate((j) => { j.doctor_id = DOC2; }),
    'service_id алга': mutate((j) => { delete j.service_id; }),
    'service_id өөр': mutate((j) => { j.service_id = SID2; }),
    'timezone алга': mutate((j) => { delete j.timezone; }),
    'duration мөр': mutate((j) => { j.duration_min = '30'; }),
    'өдөр дутуу (тасарсан)': mutate((j) => { j.days.pop(); }),
    'өдрийн дараалал': mutate((j) => { j.days.reverse(); }),
    'end = start': mutate((j) => { const d = j.days.find((x) => x.slots.length); d.slots[0].end = d.slots[0].start; }),
    'label зөрсөн': mutate((j) => { const d = j.days.find((x) => x.date === LINK); d.slots[0].label = '11:00'; }),
    'цаг эрэмбэгүй': mutate((j) => { const d = j.days.find((x) => x.date === LINK); d.slots.reverse(); }),
    // Холбоосын өдөр энэ долоо хоногт → хүсэлт өнөөдрөөс эхэлнэ; өнөөдрийн 08:00 (одоо 09:00) = хуучирсан хариу
    'эхэлсэн цаг (хуучирсан хариу)': mutate((j) => { assert.equal(j.days[0].date, '2026-12-05'); j.days[0].slots.unshift(slot('2026-12-05', '08:00')); }),
  };
  const LINK = '2026-12-06';
  for (const [label, handler] of Object.entries(cases)) {
    const p = await page(t, { query: q(SID, LINK), handler });
    assert.equal(p.day(), null, label);
    assert.match(p.alert(), /бүрэн шалгаж чадсангүй/, label);
    assert.ok(p.d.querySelector('#ub-alert [data-ub-reload]'), label);
    assert.ok(p.st.methods.every((m) => m === 'GET'), label);
  }
});

test('ажилтангүй эмнэлэг (doctor_id-гүй хүсэлт): хариуны doctor_id ЯГ null байх ёстой — алга / утгатай бол «шалгаж чадсангүй»', async (t) => {
  const ok = await page(t, { query: q(SID, '2026-12-10'), doctors: [] });
  assert.equal(ok.st.reads[0].doc, null);
  assert.equal(ok.day(), '2026-12-10');
  for (const [label, fn] of [['алга', (j) => { delete j.doctor_id; }], ['утгатай', (j) => { j.doctor_id = DOC1; }], ['хоосон мөр', (j) => { j.doctor_id = ''; }]]) {
    const p = await page(t, { query: q(SID, '2026-12-10'), doctors: [], handler: mutate(fn) });
    assert.equal(p.day(), null, label);
    assert.match(p.alert(), /бүрэн шалгаж чадсангүй/, label);
  }
});

test('цагийн шинэлэг байдал (өнөөдрийн холбоос): эхлэхээс 1 с өмнө → сонгоно; яг эхлэх / 1 с-ийн дараа / хариу ирэх хооронд эхэлсэн → «шалгаж чадсангүй» (хүлцэлгүй)', async (t) => {
  const T9 = Date.parse('2026-12-05T09:00:00+08:00');
  const today = '2026-12-05';
  const labels = (d) => (d === today ? ['09:00', '14:00'] : ['10:00']);
  const before = await page(t, { query: q(SID, today), labels, now0: T9 - 1000 });
  assert.equal(before.day(), today);
  assert.deepEqual(before.slots(), ['09:00', '14:00'], 'UB өгсөн цагийг дахин шүүхгүй (мэдэгдэх хугацаа — UB-ийнх)');
  for (const [label, now0, pastOk] of [['яг эхлэх', T9, false], ['1 с-ийн дараа', T9 + 1000, true]]) {
    const p = await page(t, { query: q(SID, today), labels, now0, handler: (url, base) => base({ pastOk }) });
    assert.equal(p.day(), null, label);
    assert.match(p.alert(), /бүрэн шалгаж чадсангүй/, label);
  }
  // Хариу 60 с удаан ирэх хооронд 09:00 эхэлсэн
  const slow = await page(t, { query: q(SID, today), labels, now0: T9 - 30000, handler: async (url, base, c) => { const r = base(); c.advance(60000); return r; } });
  assert.equal(slow.day(), null);
  assert.match(slow.alert(), /бүрэн шалгаж чадсангүй/);
});

test('буруу / хуучирсан холбоос: юу ч барихгүй, юу ч илгээхгүй; үйлчилгээ буруу → сонгохгүй; өдөр буруу / өнгөрсөн / хязгаараас хэтэрсэн → үйлчилгээг л сонгож, өөр өдөр чимээгүй сонгохгүй', async (t) => {
  for (const [label, sid] of [['каталогт байхгүй UUID', '33333333-3333-4333-8333-333333333333'], ['UUID биш, HTML', '<img src=x onerror=alert(1)>'], ['хоосон', '']]) {
    const p = await page(t, { query: q(sid, '2026-12-10') });
    assert.equal(p.service(), '', label);
    assert.equal(p.st.reads.length, 0, label);
    assert.match(p.alert(), /Холбоос дахь үйлчилгээ одоогоор онлайнаар захиалагдахгүй байна/, label);
    assert.equal(p.d.querySelector('#ub-alert img, #ub-alert script'), null, `${label}: холбоосын утга хуудсанд орсон`);
    assert.equal(p.w.location.search, '?utm_source=messenger', label);
  }
  for (const [label, day] of [['байхгүй огноо', '2026-02-30'], ['хэлбэр буруу', '12/10/2026'], ['өчигдөр', '2026-12-04'], ['хязгаараас 1 өдөр хэтэрсэн', '2027-01-05'], ['HTML', '<b>x</b>']]) {
    const p = await page(t, { query: q(SID, day) });
    assert.equal(p.service(), SID, label);
    assert.match(p.alert(), /Холбоос дахь өдөр хуучирсан эсвэл буруу байна/, label);
    assert.equal(p.st.reads.length, 1, `${label}: ердийн хуанли`);
    assert.equal(p.day(), null, `${label}: өөр өдөр чимээгүй сонгосон`);
    assert.equal(p.d.querySelector('#ub-alert b'), null, label);
  }
  // Хязгаарын сүүлийн өдөр (өнөөдөр + 30) — зөв
  const edge = await page(t, { query: q(SID, '2027-01-04') });
  assert.equal(edge.day(), '2027-01-04');
  // Зөвхөн өдөр (үйлчилгээгүй), зөвхөн үйлчилгээ (өдөргүй)
  const dayOnly = await page(t, { query: '?day=2026-12-10' });
  assert.equal(dayOnly.service(), '');
  assert.equal(dayOnly.st.reads.length, 0);
  assert.match(dayOnly.alert(), /үйлчилгээ одоогоор онлайнаар захиалагдахгүй/);
  assert.equal(dayOnly.w.location.search, '');
  const svcOnly = await page(t, { query: `?ub_service=${SID}` });
  assert.equal(svcOnly.service(), SID);
  assert.match(svcOnly.alert(), /өдөр хуучирсан эсвэл буруу/);
  assert.equal(svcOnly.day(), null);
  // Ганц үйлчилгээтэй эмнэлэгт буруу үйлчилгээ → ганц үйлчилгээг сонгоно, өдөр сонгохгүй
  const one = await page(t, { query: q('33333333-3333-4333-8333-333333333333', '2026-12-10'), services: 1 });
  assert.equal(one.service(), SID);
  assert.equal(one.day(), null);
});

test('хоцорсон холбоосын хариу ба үйлчлүүлэгчийн шинэ сонголт: үйлчилгээ / эмч / долоо хоног / өдөр солигдвол хуучин хариу дарахгүй, холбоосын өдөр сонгогдохгүй', async (t) => {
  // Эхний (холбоосын) availability-г хүлээлгэнэ; дараагийнх шууд
  const deferredFirst = () => {
    const c = { finish: null, calls: 0 };
    c.handler = (url, base) => (++c.calls === 1 ? new Promise((resolve) => { c.finish = () => resolve(base()); }) : base());
    return c;
  };
  // (1) Үйлчилгээ солив
  const a = deferredFirst();
  const pa = await page(t, { query: q(SID, '2026-12-10'), handler: a.handler });
  assert.equal(pa.day(), null);
  pa.pick('#ub-service', SID2);
  await flush();
  assert.equal(pa.st.reads.at(-1).sid, SID2);
  const afterSvc = pa.day();
  assert.equal(afterSvc, '2026-12-05', 'шинэ үйлчилгээнд ердийн эхний өдөр');
  a.finish();
  await flush();
  assert.equal(pa.service(), SID2);
  assert.equal(pa.day(), afterSvc, 'хуучин холбоосын хариу шинэ сонголтыг дарсан');
  assert.ok(pa.alertHidden());
  // (2) Эмч солив («Аль нь ч болно» → тодорхой эмч)
  const b = deferredFirst();
  const pb = await page(t, { query: q(SID, '2026-12-10'), doctors: TWO, handler: (url, base) => (url.searchParams.get('doctor_id') === DOC1 && b.calls === 0 ? (b.calls++, new Promise((resolve) => { b.finish = () => resolve(base()); })) : base()) });
  const radio = pb.d.querySelector(`input[name="ub-doctor"][value="${DOC2}"]`);
  radio.checked = true;
  radio.dispatchEvent(new pb.w.Event('change', { bubbles: true }));
  await flush();
  assert.equal(pb.st.reads.at(-1).doc, DOC2);
  const afterDoc = pb.day();
  b.finish();
  await flush();
  assert.equal(pb.day(), afterDoc);
  assert.notEqual(pb.day(), '2026-12-10');
  // (3) Холбоосын хүсэлт хүлээгдэж байх үед хуанли идэвхгүй (долоо хоног солих боломжгүй — ердийн UI); «шалгаж чадсангүй» төлөвт
  //     30 с-ийн шинэчлэлт хүлээгдэж байхад дараагийн 2 долоо хоног руу шилжив → шинэчлэлтийн хариу шинэ мужийг дарахгүй
  const c = deferredFirst();
  const pc0 = await page(t, { query: q(SID, '2026-12-10'), handler: c.handler });
  assert.equal(pc0.d.querySelector('#ub-day-group').disabled, true, 'хүлээгдэж буй үед хуанли идэвхтэй');
  c.finish();
  await flush();
  let partialC = true;
  let holdC = null;
  const pc = await page(t, { query: q(SID, '2026-12-10'), doctors: TWO, handler: (url, base) => {
    if (partialC && url.searchParams.get('doctor_id') === DOC2) return reply({ error: { code: 'INTERNAL', message: 'x' } }, 500);
    if (holdC === 'hold') return new Promise((resolve) => { holdC = () => resolve(base()); });
    return base();
  } });
  assert.match(pc.alert(), /бүрэн шалгаж чадсангүй/);
  partialC = false;
  holdC = 'hold';
  pc.advance(30000);
  const tickC = pc.tick();
  await flush();
  const held = holdC;
  holdC = null;
  assert.equal(typeof held, 'function', 'шинэчлэлт хүсэлт явуулаагүй (уралдаан шалгагдаагүй)');
  pc.d.querySelector('[data-ub-week="1"]').click();
  await flush();
  assert.equal(pc.st.reads.at(-1).from, '2026-12-21');
  held();
  await tickC;
  await flush();
  assert.ok(pc.day() === null || pc.day() >= '2026-12-21', `хуучин мужийн өдөр сонгогдсон: ${pc.day()}`);
  assert.notEqual(pc.day(), '2026-12-10');
  assert.ok(pc.alertHidden(), pc.alert());
  // (4) «Шалгаж чадсангүй» төлөвт: 30 с-ийн шинэчлэлт хүлээгдэж байхад үйлчлүүлэгч өдөр сонгов → шинэчлэлт дарахгүй
  let partial = true;
  let release = null;
  const pd = await page(t, { query: q(SID, '2026-12-10'), doctors: TWO, handler: (url, base) => {
    if (partial && url.searchParams.get('doctor_id') === DOC2) return reply({ error: { code: 'INTERNAL', message: 'x' } }, 500);
    if (release === 'hold') return new Promise((resolve) => { release = () => resolve(base()); });
    return base();
  } });
  assert.equal(pd.day(), null);
  partial = false;
  release = 'hold';
  pd.advance(30000);
  const pending = pd.tick();
  await flush();
  assert.equal(typeof release, 'function', 'шинэчлэлт хүсэлт явуулаагүй (уралдаан шалгагдаагүй)');
  const input = pd.d.querySelector('input[name="ub-day"][value="2026-12-11"]');
  input.checked = true;
  input.dispatchEvent(new pd.w.Event('change', { bubbles: true }));
  assert.equal(pd.day(), '2026-12-11');
  release();
  await pending;
  await flush();
  assert.equal(pd.day(), '2026-12-11', 'шинэчлэлт үйлчлүүлэгчийн өдрийг дарсан');
  assert.ok(pd.alertHidden(), pd.alert());
  // (5) Холбоосын өдөр сонгогдсоны дараа үйлчлүүлэгч өөр өдөр сонгов → шинэчлэлт дарахгүй
  const pe = await page(t, { query: q(SID, '2026-12-10') });
  const other = pe.d.querySelector('input[name="ub-day"][value="2026-12-12"]');
  other.checked = true;
  other.dispatchEvent(new pe.w.Event('change', { bubbles: true }));
  pe.advance(30000);
  await pe.tick();
  await flush();
  assert.equal(pe.day(), '2026-12-12');
});

test('ердийн зочин (холбоосгүй) хуучнаараа: URL хөндөхгүй, сул цагийн хариуг хатуу шалгахгүй, ганц үйлчилгээ + эхний сул өдрийг автоматаар сонгоно', async (t) => {
  // Олон үйлчилгээ — юу ч сонгохгүй, хүсэлтгүй
  const many = await page(t, { query: '?utm_source=fb&svc=foo' });
  assert.equal(many.service(), '');
  assert.equal(many.st.reads.length, 0);
  assert.deepEqual(many.replaced, []);
  assert.equal(many.w.location.search, '?utm_source=fb&svc=foo');
  assert.ok(many.alertHidden());
  // Ганц үйлчилгээ: таних талбаргүй, end-гүй хуучин хэлбэрийн хариу ч харагдана; эхний сул өдөр сонгогдоно
  const lenient = (url) => {
    const from = url.searchParams.get('from');
    return reply({ days: [{ date: from, slots: [{ start: `${from}T14:00:00+08:00`, label: '14:00' }] }] });
  };
  const one = await page(t, { services: 1, handler: lenient });
  assert.equal(one.service(), SID);
  assert.equal(one.day(), '2026-12-05');
  assert.deepEqual(one.slots(), ['14:00']);
  assert.ok(one.alertHidden());
  assert.deepEqual(one.replaced, []);
  // Эхний 2 долоо хоног хоосон → дараагийнх руу автоматаар (хуучин зан төлөв)
  const empty = await page(t, { services: 1, labels: (d) => (d >= '2026-12-14' ? ['10:00'] : []) });
  assert.equal(empty.st.reads.length, 2);
  assert.equal(empty.day(), '2026-12-14');
});
