import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const html = read('index.html');
const widget = read('assets/js/booking.js').replace(/^import .+;$/gm, '');
const staff = read('assets/js/booking-staff.js').replace(/^export /gm, '');
const flush = () => new Promise(resolve => setImmediate(resolve));
const day = '2026-12-13';
const start = label => day + 'T' + label + ':00+08:00';
const reply = data => ({ ok: true, status: 200, json: async () => data, headers: new Headers() });
const days = labels => ({ days: [{ date: day, slots: labels.map(label => ({ start: start(label), label })) }] });

async function calendar(t) {
  const dom = new JSDOM(html, { url: 'https://example.test/#contact', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const w = dom.window;
  const d = w.document;
  let now = Date.parse('2026-12-05T01:00:00Z');
  w.Date.now = () => now;
  w.matchMedia = () => ({ matches: true });
  const timers = new Map();
  w.setInterval = (fn, ms) => { timers.set(ms, fn); return ms; };
  const state = { labels: ['13:00', '15:00'], reads: 0, handler: null };
  w.fetch = async (raw, options) => {
    const url = new URL(raw);
    assert.equal(options.method, 'GET');
    if (url.pathname.endsWith('/clinic')) return reply({ channel: { horizon_days: 30 } });
    if (url.pathname.endsWith('/services')) return reply({ services: [{ id: 'test', name: 'Үйлчилгээ', duration_min: 30, price: 1 }] });
    if (url.pathname.endsWith('/doctors')) return reply({ doctor_required: true, doctors: [{ id: 'staff', name: 'Туршилтын эмч' }] });
    assert.ok(url.pathname.endsWith('/availability'));
    assert.equal(url.searchParams.get('doctor_id'), 'staff');
    assert.equal(options.cache, 'no-store');
    state.reads++;
    return state.handler ? state.handler(url) : reply(days(state.labels));
  };
  w.eval("const API_BASE='https://example.test/web', PUBLISHABLE_KEY='pk_test_widget';\n" + staff + '\n' + widget);
  await flush();
  assert.equal(state.reads, 1);
  return {
    w, d, state,
    advance: ms => { now += ms; },
    tick: () => timers.get(30000)(),
    slots: () => [...d.querySelectorAll('.ub__slot')].map(l => l.textContent.trim()),
    choose(label) {
      const input = d.querySelector('input[name="ub-slot"][value="' + start(label) + '"]');
      input.click();
      return input;
    },
  };
}

test('Нээлттэй хуанли цуцлагдсан цагийг шинэчилж сонголт, бичсэн мэдээлэл, фокусыг хадгална', async t => {
  const { w, d, state, slots, tick, advance, choose } = await calendar(t);
  const selected = choose('15:00');
  selected.focus();
  d.querySelector('#ub-name').value = 'Туршилт';
  const page = w.document;
  state.labels = ['13:00', '14:00', '15:00'];
  advance(30000);
  await tick();
  assert.deepEqual(slots(), state.labels);
  assert.equal(w.document, page);
  assert.equal(d.querySelector('input[name="ub-day"]:checked').value, day);
  assert.equal(d.querySelector('input[name="ub-slot"]:checked').value, start('15:00'));
  assert.equal(d.activeElement.value, start('15:00'));
  assert.equal(d.querySelector('#ub-name').value, 'Туршилт');
  state.labels = ['13:00', '14:00'];
  advance(30000);
  await tick();
  assert.equal(d.querySelector('input[name="ub-slot"]:checked'), null);
  assert.equal(d.querySelector('#ub-summary').hidden, true);
  assert.match(d.querySelector('#ub-alert').textContent, /Өөр сул цаг сонгоно уу/);
  assert.equal(state.reads, 3);
});

test('Табдаа буцахад хүсэлт давхардахгүй, далд болон төлбөрийн дэлгэцийн хуанлийг шинэчлэхгүй', async t => {
  const { w, d, state, advance, tick, slots } = await calendar(t);
  let hidden = true;
  Object.defineProperty(d, 'hidden', { get: () => hidden });
  advance(30000);
  await tick();
  assert.equal(state.reads, 1);
  hidden = false;
  let finish;
  state.handler = () => new Promise(resolve => { finish = resolve; });
  w.dispatchEvent(new w.Event('focus'));
  d.dispatchEvent(new w.Event('visibilitychange'));
  w.dispatchEvent(new w.Event('pageshow'));
  assert.equal(state.reads, 2);
  finish(reply(days(['14:00'])));
  await flush();
  assert.deepEqual(slots(), ['14:00']);
  d.querySelector('#ubForm').classList.add('is-sent');
  advance(30000);
  await tick();
  assert.equal(state.reads, 2);
});

test('Хоцорсон хариу өөр долоо хоногийн сонголтыг дарахгүй. Retry-After хугацааг хүлээнэ', async t => {
  const { d, state, slots, tick, advance } = await calendar(t);
  let finish;
  state.handler = () => new Promise(resolve => { finish = resolve; });
  advance(30000);
  const pending = tick();
  state.handler = url => {
    const date = url.searchParams.get('from');
    return reply({ days: [{ date, slots: [{ start: date + 'T10:00:00+08:00', label: '10:00' }] }] });
  };
  d.querySelector('[data-ub-week="1"]').click();
  await flush();
  assert.deepEqual(slots(), ['10:00']);
  finish(reply(days(['14:00'])));
  await pending;
  assert.deepEqual(slots(), ['10:00']);

  state.handler = () => ({ ok: false, status: 429, headers: new Headers({ 'Retry-After': '60' }), json: async () => ({ error: { code: 'RATE_LIMITED' } }) });
  advance(30000);
  await tick();
  const reads = state.reads;
  advance(30000);
  await tick();
  assert.equal(state.reads, reads);
  assert.deepEqual(slots(), ['10:00']);
  advance(30000);
  await tick();
  assert.equal(state.reads, reads + 1);
});
