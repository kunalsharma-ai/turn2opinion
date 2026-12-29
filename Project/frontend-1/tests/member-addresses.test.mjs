// SampConnect and Social Rewards open from an address the server already sends to this website, so a deploy is only a new image.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addressOf, normalizePath, pathOfAddress } from '../src/router/address.js';

const address = (to) => addressOf(normalizePath(to), to);
const back = (href) => pathOfAddress(...Object.values((({ pathname, search }) => ({ pathname, search }))(new URL(href, 'https://demo.invalid'))));

test('a newer member page has a dashboard address, and the address opens the same page', () => {
  for (const page of ['connect', 'social-rewards']) {
    assert.equal(address(`/member/${page}/`), `/member/dashboard/?page=${page}`);
    assert.equal(back(address(`/member/${page}/`)), `/member/${page}/`);
    assert.equal(back(`/member/${page}/`), `/member/${page}/`); // its own address works too
  }
});

test('the section to open stays in the address', () => {
  const href = address('/member/connect/?s=messages');
  assert.equal(href, '/member/dashboard/?page=connect&s=messages');
  assert.equal(new URL(href, 'https://demo.invalid').searchParams.get('s'), 'messages');
});

test('every other address is as before', () => {
  assert.equal(address('/member/dashboard/'), '/member/dashboard/');
  assert.equal(address('/paid-surveys'), '/paid-surveys/');
  assert.equal(back('/member/dashboard/'), '/member/dashboard/');
  assert.equal(back('/member/dashboard/?page=settings'), '/member/dashboard/');
  assert.equal(back('/member/dashboard/?page=../login'), '/member/dashboard/');
  assert.equal(back('/member/rewards/?page=connect'), '/member/rewards/');
});
