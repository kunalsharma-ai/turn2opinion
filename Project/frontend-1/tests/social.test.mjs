// Social accounts: each network takes only a full profile URL on its own domain (src/member/v6/lib/validate/social.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSocialUrl } from '../src/member/v6/lib/validate/social.js';
import { validatePhone } from '../src/member/v6/lib/validate/phone.js';
import { fieldSpec, validateField } from '../src/member/v6/lib/validate/fields.js';

const pass = (v, net, norm) => {
  const r = validateSocialUrl(v, net);
  assert.equal(r.level, 'pass', `${net}: ${v} -> ${r.code}`);
  if (norm) assert.equal(r.norm, norm);
};
const code = (v, net) => validateSocialUrl(v, net).code;

test('valid profile URLs pass and are tidied to https', () => {
  pass('https://www.instagram.com/asha.k/', 'instagram', 'https://www.instagram.com/asha.k');
  pass('instagram.com/asha_k', 'instagram', 'https://www.instagram.com/asha_k');
  pass('https://m.facebook.com/asha.kumar', 'facebook', 'https://www.facebook.com/asha.kumar');
  pass('https://www.facebook.com/profile.php?id=100012345678', 'facebook', 'https://www.facebook.com/profile.php?id=100012345678');
  pass('fb.com/asha.kumar', 'facebook');
  pass('https://in.linkedin.com/in/asha-kumar-12ab/', 'linkedin', 'https://www.linkedin.com/in/asha-kumar-12ab');
  pass('https://www.youtube.com/@AshaCooks', 'youtube', 'https://www.youtube.com/@AshaCooks');
  pass('https://youtube.com/channel/UC1234567890abcdefghijkl', 'youtube');
  pass('https://x.com/asha_k', 'x', 'https://x.com/asha_k');
  pass('https://twitter.com/asha_k', 'x', 'https://x.com/asha_k');
});

test('a bare username is refused: a full URL is needed', () => {
  for (const net of ['instagram', 'facebook', 'linkedin', 'youtube', 'x']) assert.equal(code('@asha_k', net), 'social_full_url');
  assert.equal(code('asha.k', 'instagram'), 'social_full_url');
});

test('a link to another site is refused', () => {
  assert.equal(code('https://www.facebook.com/asha', 'instagram'), 'social_domain');
  assert.equal(code('https://instagram.com.evil.io/asha', 'instagram'), 'social_domain');
  assert.equal(code('https://threads.net/@asha', 'x'), 'social_domain');
  assert.equal(code('https://youtu.be/dQw4w9WgXcQ', 'youtube'), 'social_domain');
  assert.equal(code('https://google.com', 'linkedin'), 'social_domain');
});

test('home pages, posts and videos are refused', () => {
  assert.equal(code('https://www.instagram.com/', 'instagram'), 'social_path');
  assert.equal(code('https://www.instagram.com/p/Cx12AbC/', 'instagram'), 'social_post');
  assert.equal(code('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'), 'social_post');
  assert.equal(code('https://x.com/asha_k/status/1234567890', 'x'), 'social_post');
  assert.equal(code('https://x.com/home', 'x'), 'social_post');
  assert.equal(code('https://www.linkedin.com/feed/', 'linkedin'), 'social_post');
  assert.equal(code('https://www.linkedin.com/company/acme', 'linkedin'), 'social_path');
  assert.equal(code('https://www.facebook.com/groups/12345', 'facebook'), 'social_post');
  assert.equal(code('https://www.instagram.com/yourname', 'instagram'), 'social_path');
  assert.equal(code('', 'instagram'), 'required');
});

test('the profile question flow uses the same URL rules; WhatsApp stays a mobile number', () => {
  assert.equal(fieldSpec('social-media-instagram').kind, 'url');
  assert.equal(validateField('social-media-x', '@asha', { A: {} }).code, 'social_full_url');
  assert.equal(validateField('social-media-linkedin', 'https://www.linkedin.com/in/asha-k', { A: {} }).level, 'pass');
  assert.equal(fieldSpec('social-media-whatsapp').kind, 'phone');
  assert.equal(validatePhone('98765 43210', { country: 'IN', mobile: true }).norm, '+919876543210');
  assert.equal(validatePhone('123', { country: 'IN', mobile: true }).code, 'phone_len');
});
