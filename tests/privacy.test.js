'use strict';
const assert = require('node:assert/strict');
const P = require('../privacy.js');

const sample = 'Email Morgan Reyes (morgan.reyes@example.test) at 125 King Street West; call +1 (416) 555-0198.';
const matches = P.detect(sample);
assert(matches.some((item) => item.type === 'EMAIL'));
assert(matches.some((item) => item.type === 'ADDRESS'));
assert(matches.some((item) => item.type === 'PHONE'));

const vault = P.createVault();
const first = P.redact(sample, vault, ['Morgan Reyes']);
assert(first.safe.includes('[EMAIL_1]'));
assert(first.safe.includes('[ADDRESS_1]'));
assert(first.safe.includes('[PHONE_1]'));
assert(first.safe.includes('[CUSTOM_1]'));
assert(!first.safe.includes('morgan.reyes@example.test'));
assert.equal(P.unredact(first.safe, vault), sample);

const second = P.redact('Send it to Morgan Reyes at morgan.reyes@example.test again.', vault, ['Morgan Reyes']);
assert(second.safe.includes('[EMAIL_1]'), 'aliases should remain stable across turns');
assert(second.safe.includes('[CUSTOM_1]'), 'manual aliases should remain stable across turns');
assert.equal(P.unredact(second.safe, vault), 'Send it to Morgan Reyes at morgan.reyes@example.test again.');

assert.equal(P.passesLuhn('4111 1111 1111 1111'), true);
assert.equal(P.passesLuhn('4111 1111 1111 1112'), false);

const credentials = [
  'password="two words"',
  'password="word\\"suffix"',
  'api_key: "example-secret-value"',
  'OPENAI_API_KEY=example-secret-value',
  'AWS_SECRET_ACCESS_KEY=example-secret-value',
  'Authorization: Bearer abcdefgh.12345678',
  'ghp_abcdefghijklmnopqrstuvwxyz123456',
  '-----BEGIN PRIVATE KEY-----\nsynthetic-key-data\n-----END PRIVATE KEY-----',
];
for (const source of credentials) {
  const credentialVault = P.createVault();
  const result = P.redact(source, credentialVault);
  assert(result.items.some((item) => item.type === 'CREDENTIAL'), source);
  assert(result.safe.includes('[MASKED_CREDENTIAL]'), source);
  assert.equal(credentialVault.tokenToValue.size, 0);
  assert.equal(P.unredact(result.safe, credentialVault), result.safe);
  if (source.includes('suffix')) assert(!result.safe.includes('suffix'));
}
const overlap = P.redact('password=alex@example.test', P.createVault(), ['password=alex']);
assert.equal(overlap.safe, '[MASKED_CREDENTIAL]');
assert(!JSON.stringify(Array.from(overlap.vault.tokenToValue)).includes('alex'));
const mixedVault = P.createVault();
const mixed = P.redact('Email alex@example.test; password=secret123; api_key=othersecret', mixedVault);
assert.equal(mixed.items.filter((item) => item.type === 'CREDENTIAL').length, 2);
assert.equal(P.unredact(mixed.safe, mixedVault), 'Email alex@example.test; password=[MASKED_CREDENTIAL]; api_key=[MASKED_CREDENTIAL]');
assert(!JSON.stringify(Array.from(mixedVault.tokenToValue)).includes('secret123'));
assert.equal(P.redact('A password policy is important', P.createVault()).items.length, 0);

const details = 'Name: Renée O\'Neil; account number: 1234-5678; personal: alex@example.test; work: alex@company.test; card number: 1234 5678 9012 3456; expiry: 12/28; CVV: 123';
const detailsVault = P.createVault();
const protectedDetails = P.redact(details, detailsVault);
for (const value of ['Renée O\'Neil', '1234-5678', 'alex@example.test', 'alex@company.test', '1234 5678 9012 3456', '12/28', '123']) {
  assert(!protectedDetails.safe.includes(value), value);
}
for (const type of ['NAME', 'ACCOUNT', 'EMAIL', 'CARD', 'CARD_EXPIRY', 'CREDENTIAL']) {
  assert(protectedDetails.items.some((item) => item.type === type), type);
}
assert(P.unredact(protectedDetails.safe, detailsVault).includes('Renée O\'Neil'));
assert(!P.unredact(protectedDetails.safe, detailsVault).includes('CVV: 123'));

const repeated = P.redact('Name: Morgan Reyes; Morgan Reyes owns account no: 12345678; number 12345678.', P.createVault());
assert(!repeated.safe.includes('Morgan Reyes'));
assert(!repeated.safe.includes('12345678'));
const adjacent = P.redact("First name: Morgan Last name: Reyes. Morgan and Reyes.", P.createVault());
assert(!adjacent.safe.includes('Morgan'));
assert(!adjacent.safe.includes('Reyes'));
assert(P.redact("Name: 'Morgan'; Morgan.", P.createVault()).safe.endsWith('[NAME_1].'));
const accountOverlap = P.redact('Account number: 123456789012345', P.createVault(), ['Account number: 1234']);
assert(!accountOverlap.safe.includes('56789012345'));
assert.equal(P.redact('The account balance is 37.', P.createVault()).items.length, 0);
console.log('privacy tests passed');
