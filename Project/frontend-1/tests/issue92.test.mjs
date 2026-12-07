// Issue #92: sign-up name check = profile name check; country guess from any get-country answer or the device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameError } from '../src/utils/nameCheck.js';
import { validateName } from '../src/member/v6/lib/validate/names.js';
import { countryFromAnswer, normCountry } from '../src/utils/countryGuess.js';

test('names the profile would block are refused at sign-up, with a message', () => {
  for (const bad of ['Simran|', '|Simran', 'Simran-', '-Simran', 'Sim--ran', 'llll', 'Test', 'A', 'Asha2', 'asdfgh', '']) {
    assert.equal(validateName(bad, { field: 'first' }).level, 'block', bad);
    assert.ok(nameError(bad, 'first').length > 5, `no message for ${JSON.stringify(bad)}`);
  }
  assert.match(nameError('Simran|', 'first'), /symbols/i);
});

test('real names in any script pass at sign-up', () => {
  for (const ok of ['Simran', 'María José', 'O’Connor', 'Jean-Luc', 'अनन्या', '王伟', 'Łukasz']) assert.equal(nameError(ok, 'first'), '', ok);
  assert.equal(nameError('K', 'middle'), '');
});

test('get-country answers in every shape give an upper-case code', () => {
  assert.equal(countryFromAnswer({ ip: '1.2.3.4', country: 'in' }), 'IN');
  assert.equal(countryFromAnswer({ data: { country: 'gb' } }), 'GB');
  assert.equal(countryFromAnswer({ countryCode: 'US' }), 'US');
  assert.equal(countryFromAnswer({ country: 'India' }), 'IN');
  assert.equal(countryFromAnswer('de'), 'DE');
  assert.equal(countryFromAnswer({ country: 'unknown' }), '');
  assert.equal(countryFromAnswer({ country: 'XX' }), '');
  assert.equal(countryFromAnswer(null), '');
  assert.equal(normCountry(' in '), 'IN');
});
