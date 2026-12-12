// Тест биш (нэр нь `*.test.mjs` биш): messenger-architecture.test.mjs үүнийг ТУСДАА `node --test` процессоор ажиллуулж,
// `--import ./tools/test/_no-network.mjs` нь тестийн дэд процесст хүрдэг эсэхийг шалгана. Сүлжээ рүү юу ч гарахгүй.
import test from 'node:test';
import assert from 'node:assert/strict';

test('сүлжээний хамгаалалт тестийн дэд процесст идэвхтэй', () => {
  assert.equal(globalThis.fetch.name, 'blockedFetch');
});
