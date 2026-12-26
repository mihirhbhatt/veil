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
// Global identifiers, phones and postal codes (checksum-gated where public).
const globalCases = [
  ['IBAN GB29 NWBK 6016 1331 9268 19', 'ACCOUNT', 'GB29 NWBK 6016 1331 9268 19'],
  ['IBAN DE89370400440532013000', 'ACCOUNT', 'DE89370400440532013000'],
  ['UK NI AB123456C', 'GOV_ID', 'AB123456C'],
  ['NHS 999 999 9999', 'GOV_ID', '999 999 9999'],
  ['PAN AAAPL1234C', 'GOV_ID', 'AAAPL1234C'],
  ['Aadhaar 2345 6789 0123', 'GOV_ID', '2345 6789 0123'],
  ['Spanish DNI 12345678Z', 'GOV_ID', '12345678Z'],
  ['French NIR 1551275123456 06', 'GOV_ID', '1551275123456 06'],
  ['CPF 529.982.247-25', 'GOV_ID', '529.982.247-25'],
  ['Canadian postal K1A 0B1', 'ADDRESS', 'K1A 0B1'],
  ['postcode SW1A 1AA', 'ADDRESS', 'SW1A 1AA'],
  ['ZIP code: 90210', 'ADDRESS', '90210'],
  ['PIN code: 110001', 'ADDRESS', '110001'],
  ['Call +91 98765 43210', 'PHONE', '+91 98765 43210'],
  ['Call +44 20 7946 0958', 'PHONE', '+44 20 7946 0958'],
  ['Call +442079460958', 'PHONE', '+442079460958'],
  ['Rue de Rivoli 12', 'ADDRESS', 'Rue de Rivoli 12'],
  ['Calle Mayor 5', 'ADDRESS', 'Calle Mayor 5'],
  ['Hauptstrasse 12', 'ADDRESS', 'Hauptstrasse 12'],
];
for (const [source, type, raw] of globalCases) {
  const vault = P.createVault();
  const result = P.redact(source, vault);
  assert(result.items.some((item) => item.type === type), `${type} not detected in: ${source} -> ${result.safe}`);
  assert(!result.safe.includes(raw), `raw value leaked in: ${source} -> ${result.safe}`);
  assert.equal(P.unredact(result.safe, vault), source, `round-trip failed: ${source}`);
}
assert.equal(P.passesIbanMod97('GB29 NWBK 6016 1331 9268 19'), true);
assert.equal(P.passesIbanMod97('GB29 NWBK 6016 1331 9268 18'), false, 'bad IBAN checksum must not cloak as IBAN');
assert.equal(P.redact('Fake IBAN GB29 NWBK 6016 1331 9268 18 should stay', P.createVault()).items.length, 0);
assert.equal(P.redact('balance 37 and code 123456 and date 2026-01-15', P.createVault()).items.length, 0, 'plain numbers/dates must not false-positive');
for (const source of ['Passwort: geheim123', 'contraseña=clave123456', 'senha: segredo123']) {
  const result = P.redact(source, P.createVault());
  assert(result.safe.includes('[MASKED_CREDENTIAL]'), `non-English credential label missed: ${source}`);
}
// Parity pass: wider secret formats, more global IDs, confidential wording.
for (const [source, type, raw] of [
  ['Steuer-ID: 12345678903', 'GOV_ID', '12345678903'],
  ['passport C12345678', 'GOV_ID', 'C12345678'],
  ['driver licence D123456789', 'GOV_ID', 'D123456789'],
  ['GPS 43.651070, -79.347015', 'ADDRESS', '43.651070'],
  ['server 192.168.1.10', 'NETWORK', '192.168.1.10'],
  ['https://wiki.internal.corp/runbook', 'NETWORK', 'wiki.internal.corp'],
  ['path /home/alex/project/notes.md', 'ADDRESS', '/home/alex/project/notes.md'],
  ['strictly confidential board deck', 'SENSITIVE', 'strictly confidential'],
  ['patient diagnosis attached', 'SENSITIVE', 'patient diagnosis'],
]) {
  const result = P.redact(source, P.createVault());
  assert(result.items.some((item) => item.type === type), `${type} not detected in: ${source} -> ${result.safe}`);
  assert(!result.safe.includes(raw), `raw value leaked in: ${source} -> ${result.safe}`);
}
assert.equal(P.passesGermanTaxId('12345678903'), true);
assert.equal(P.passesGermanTaxId('12345678900'), false);
assert.equal(P.redact('Steuer-ID: 12345678900', P.createVault()).items.some((i) => i.type === 'GOV_ID'), false);
assert.equal(P.redact('ordinary text about passports and driving licences', P.createVault()).items.length, 0);
for (const [source, secret] of [
  ['JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123456', 'eyJhbGciOiJIUzI1NiJ9'],
  ['db postgres://admin:supersecret@db.internal:5432/prod', 'supersecret'],
  ['hook https://hooks.slack.com/services/T000/B000/XXXXsecret', 'XXXXsecret'],
  ['key pk_live_51H7examplekey1234', 'pk_live_51H7examplekey1234'],
  ['key glpat-1234567890abcdef', 'glpat-1234567890abcdef'],
  ['key ASIA1234567890ABCDEF', 'ASIA1234567890ABCDEF'],
  ['token Xk9pQ2mZ7vR4sT8wY3nB6hJ5fD8saQ2', 'Xk9pQ2mZ7vR4sT8wY3nB6hJ5fD8saQ2'],
  ['-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC'],
]) {
  const result = P.redact(source, P.createVault());
  assert(result.safe.includes('[MASKED_CREDENTIAL]'), `credential format missed: ${source} -> ${result.safe}`);
  assert(!result.safe.includes(secret), `secret leaked in: ${source} -> ${result.safe}`);
}
assert.equal(P.redact('commit a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8 is public', P.createVault()).items.length, 0, 'git SHA with hash context must not flag');
assert.equal(P.redact('uuid 550e8400-e29b-41d4-a716-446655440000 trace', P.createVault()).items.length, 0, 'UUIDs are trace IDs, not secrets');
console.log('privacy tests passed');
