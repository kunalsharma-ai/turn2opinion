// Issue #81: members and guardians see "Teen", never "Minor"; stored ids (category `minor`, MINOR-2026.10) stay as they are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shownVersion, TERMS_VERSION, TERMS_VERSION_SHOWN, CHAPTERS } from '../src/data/teen/agreement.js';

test('the stored agreement id is unchanged', () => {
  assert.equal(TERMS_VERSION, 'MINOR-2026.10');
});

test('versions are shown with Teen', () => {
  assert.equal(TERMS_VERSION_SHOWN, 'TEEN-2026.10');
  assert.equal(shownVersion('MINOR-2026.10'), 'TEEN-2026.10');
  assert.equal(shownVersion('T2O-TEEN-REG-2026.11'), 'T2O-TEEN-REG-2026.11');
  assert.equal(shownVersion(undefined), '');
});

test('the Teen agreement text never says minor', () => {
  assert.doesNotMatch(JSON.stringify(CHAPTERS), /\bminors?\b/i);
});
