// Issue #107: a sent follow request must still show after a refresh. /api/v1/socials has no per-member
// status, so the card joins it with the member's own requests (GET /api/v1/follow-social/verify).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptSocials } from '../src/member/data/source.js';

const pages = [
  { platform: 'Instagram', url: 'https://instagram.com/t2o', points: 50 },
  { platform: 'LinkedIn', url: 'https://linkedin.com/t2o', points: 40 },
  { platform: 'YouTube', url: 'https://youtube.com/t2o', points: 30 },
  { platform: 'Facebook', url: 'https://facebook.com/t2o', points: 20 }
];
const req = (platform, status, extra = {}) => ({ platform, status, user: 'asha', created: { By: { _id: 'm1' } }, createdAt: '2026-12-08T10:00:00Z', ...extra });

test('pending, approved and rejected requests survive a reload', () => {
  const rows = adaptSocials(pages, [req('instagram', 'pending'), req('LinkedIn', 'approved'), req('YouTube', 'rejected', { reason: 'Screenshot unclear' })], 'm1');
  const by = Object.fromEntries(rows.map((r) => [r.platform, r]));
  assert.equal(by.Instagram.status, 'pending');
  assert.equal(by.LinkedIn.status, 'rewarded');
  assert.equal(by.YouTube.status, 'rejected');
  assert.equal(by.YouTube.reason, 'Screenshot unclear');
  assert.equal(by.YouTube.handle, 'asha');
  assert.equal(by.Facebook.status, 'not_started');
});

test('the newest request per page wins (a rejected one sent again is pending)', () => {
  const rows = adaptSocials(pages, [req('Instagram', 'rejected', { createdAt: '2026-12-01T00:00:00Z' }), req('Instagram', 'pending', { updatedAt: '2026-12-08T11:00:00Z' })], 'm1');
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].reason, '');
});

test("staff accounts only see their own status, not other members' requests", () => {
  const rows = adaptSocials(pages, [{ ...req('Instagram', 'approved'), created: { By: { _id: 'other' } } }], 'm1');
  assert.equal(rows[0].status, 'not_started');
});

test('no requests or a failed list keep the old behaviour', () => {
  assert.equal(adaptSocials(pages).every((r) => r.status === 'not_started'), true);
  assert.equal(adaptSocials(pages, null, 'm1').length, 4);
});
