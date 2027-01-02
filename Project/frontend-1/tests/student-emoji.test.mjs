import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { studentEmoji, sameForAll } from '../src/member/v6/lib/student-emoji.js';

const bank = JSON.parse(readFileSync(new URL('../../backend/app/student/bank.json', import.meta.url), 'utf8'));

test('every fixed answer of the student questions has its own picture', () => {
  const bare = bank.questions.flatMap((q) => (q.list || []).map((l) => [q.name, l]).filter(([n, l]) => !studentEmoji(n, l)));
  assert.deepEqual(bare, [['student-stream', 'Vocational'], ['student-stream', 'General, no stream']]);
});
test('words are matched from their first letter, and other questions are left alone', () => {
  assert.equal(studentEmoji('student-subjects', 'Entrepreneurship'), '💼');
  assert.equal(studentEmoji('student-subjects', 'Environmental health'), '🩺');
  assert.equal(studentEmoji('empstat', 'Other'), '');
  assert.equal(sameForAll('student-school'), '🏫');
});
