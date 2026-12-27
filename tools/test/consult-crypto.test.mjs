// «Онлайн үзлэг» — нууцлалын туслахууд (api/_lib/consult/crypto.js): зориулалт бүрт тусдаа түлхүүр, refresh token-ийн
// шифр (AES-256-GCM, баримтын замд уясан), `state`-ийн гарын үсэг. Сүлжээгүй, I/O-гүй. Бүх түлхүүр ЗОХИОМОЛ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ConsultCryptoError, deriveKey, open, randomHex, sameText, seal, sha256hex, sign, signedOk } from '../../api/_lib/consult/crypto.js';

const MASTER = 'm'.repeat(40);
const code = (fn) => { try { fn(); } catch (e) { return e instanceof ConsultCryptoError ? e.code : `other:${e.name}`; } return 'no-throw'; };

test('deriveKey: 32 байт, тогтвортой; зориулалт, эх түлхүүр өөр бол түлхүүр өөр; богино эх түлхүүр, хоосон зориулалтыг хүлээж авахгүй', () => {
  const a = deriveKey(MASTER, 'oauth-refresh');
  assert.equal(a.length, 32);
  assert.deepEqual(a, deriveKey(MASTER, 'oauth-refresh'));
  assert.notDeepEqual(a, deriveKey(MASTER, 'oauth-state'), 'зориулалт бүрт тусдаа түлхүүр');
  assert.notDeepEqual(a, deriveKey('n'.repeat(40), 'oauth-refresh'));
  assert.equal(code(() => deriveKey('short', 'x')), 'no_key');
  assert.equal(code(() => deriveKey('m'.repeat(31), 'x')), 'no_key');
  assert.equal(code(() => deriveKey(undefined, 'x')), 'no_key');
  assert.equal(code(() => deriveKey(MASTER, '')), 'no_purpose');
});

test('seal/open: буцаж задарна; хэлбэр `v1.<iv>.<шифр>.<tag>`; ижил утгыг хоёр удаа шифрлэхэд өөр гарна; задлаагүй утга шифрт харагдахгүй', () => {
  const key = deriveKey(MASTER, 'oauth-refresh');
  const secret = '1//зохиомол-refresh-token-0123456789';
  const s1 = seal(key, secret, 'consult_google/oauth');
  const s2 = seal(key, secret, 'consult_google/oauth');
  assert.match(s1, /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{22}$/);
  assert.notEqual(s1, s2, 'IV санамсаргүй');
  assert.equal(open(key, s1, 'consult_google/oauth'), secret);
  assert.equal(open(key, s2, 'consult_google/oauth'), secret);
  assert.ok(!s1.includes('refresh') && !Buffer.from(s1.split('.')[2], 'base64url').toString('latin1').includes('refresh-token'));
  assert.equal(code(() => seal(key, '', 'x')), 'empty');
});

test('open: өөр түлхүүр, өөр баримтын зам (aad), өөрчилсөн шифр / tag / iv, буруу хэлбэр → bad_seal (хэсэгчлэн задлахгүй)', () => {
  const key = deriveKey(MASTER, 'oauth-refresh');
  const sealed = seal(key, 'нууц утга', 'consult_google/oauth');
  const [v, iv, ct, tag] = sealed.split('.');
  const flip = (s) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
  assert.equal(code(() => open(deriveKey(MASTER, 'oauth-state'), sealed, 'consult_google/oauth')), 'bad_seal', 'өөр зориулалтын түлхүүр');
  assert.equal(code(() => open(deriveKey('n'.repeat(40), 'oauth-refresh'), sealed, 'consult_google/oauth')), 'bad_seal', 'эх түлхүүр солигдсон');
  assert.equal(code(() => open(key, sealed, 'consult_google/other')), 'bad_seal', 'шифрийг өөр баримт руу зөөсөн');
  assert.equal(code(() => open(key, [v, iv, flip(ct), tag].join('.'), 'consult_google/oauth')), 'bad_seal');
  assert.equal(code(() => open(key, [v, iv, ct, flip(tag)].join('.'), 'consult_google/oauth')), 'bad_seal');
  assert.equal(code(() => open(key, [v, flip(iv), ct, tag].join('.'), 'consult_google/oauth')), 'bad_seal');
  for (const bad of ['', 'v1', 'v2.' + [iv, ct, tag].join('.'), [v, iv, ct].join('.'), [v, 'AAAA', ct, tag].join('.'), [v, iv, ct, 'AAAA'].join('.'), [v, iv, 'a b', tag].join('.'), null, undefined, 42, {}]) {
    assert.equal(code(() => open(key, bad, 'consult_google/oauth')), 'bad_seal', String(bad));
  }
});

test('sign/signedOk: зөв гарын үсэг л; өгөгдөл, түлхүүр өөр бол үгүй; буруу хэлбэрийн гарын үсэгт алдаа шидэхгүй', () => {
  const key = deriveKey(MASTER, 'oauth-state');
  const sig = sign(key, 'oauth-state.v1.payload');
  assert.match(sig, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(signedOk(key, 'oauth-state.v1.payload', sig), true);
  assert.equal(signedOk(key, 'oauth-state.v1.payloae', sig), false);
  assert.equal(signedOk(deriveKey(MASTER, 'oauth-refresh'), 'oauth-state.v1.payload', sig), false);
  for (const bad of ['', 'x', sig.slice(0, -1), `${sig}A`, null, undefined, 7, 'a'.repeat(200), 'ийм тэмдэгт']) assert.equal(signedOk(key, 'oauth-state.v1.payload', bad), false);
});

test('sameText, sha256hex, randomHex', () => {
  assert.equal(sameText('abc', 'abc'), true);
  assert.equal(sameText('abc', 'abd'), false);
  assert.equal(sameText('abc', 'abcd'), false);
  assert.equal(sameText('abc', undefined), false);
  assert.equal(sameText(1, 1), false);
  assert.equal(sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.match(randomHex(), /^[0-9a-f]{32}$/);
  assert.match(randomHex(32), /^[0-9a-f]{64}$/);
  assert.notEqual(randomHex(32), randomHex(32));
});
