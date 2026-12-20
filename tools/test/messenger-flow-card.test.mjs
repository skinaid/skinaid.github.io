import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const src = readFileSync(new URL('../../admin/m-messenger.js', import.meta.url), 'utf8');
const start = src.indexOf('function flowCardHtml(d) {');
const end = src.indexOf('function cardHtml(d) {', start);
assert.ok(start >= 0 && end > start);
const render = runInNewContext('(' + src.slice(start, end).trim() + ')', {
  esc: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
  fmtDate: () => 'date', FLOW_STEP_TEXT: { end: 'end' },
  isMediaFlowDraft: () => false, sendRow: () => '<span>send-status</span>'
});
const base = { id: 'fake', flow: { step: 'end' }, userText: '[нэр]', sendStatus: 'skipped' };
test('flow handoff displays only fixed recognized reasons and staff action', () => {
  const html = render({ ...base, route: 'handoff', reasons: ['name_not_taken', 'text_truncated', '<private>'] });
  assert.match(html, /Ажилтны хариу шаардлагатай/);
  assert.match(html, /Нэр гэж аваагүй бичвэр/);
  assert.match(html, /Мессеж таслагдсан/);
  assert.doesNotMatch(html, /private/);
  assert.match(html, /send-status/);
});
test('older handoff still prompts staff; ordinary flow does not', () => {
  assert.match(render({ ...base, route: 'handoff' }), /Ажилтны хариу шаардлагатай/);
  assert.doesNotMatch(render({ ...base, route: 'auto_candidate', reasons: ['name_not_taken'] }), /Ажилтны хариу шаардлагатай/);
});
test('reason variants and malformed reasons do not invent explanations', () => {
  const name = render({ ...base, route: 'handoff', reasons: ['name_not_taken'] });
  assert.match(name, /Нэр гэж аваагүй бичвэр/);
  assert.doesNotMatch(name, /Мессеж таслагдсан/);
  const trunc = render({ ...base, route: 'handoff', reasons: ['text_truncated'] });
  assert.match(trunc, /Мессеж таслагдсан/);
  assert.doesNotMatch(trunc, /Нэр гэж аваагүй бичвэр/);
  const malformed = render({ ...base, route: 'handoff', reasons: 'name_not_taken' });
  assert.match(malformed, /Ажилтны хариу шаардлагатай/);
  assert.doesNotMatch(malformed, /Нэр гэж аваагүй бичвэр/);
});
