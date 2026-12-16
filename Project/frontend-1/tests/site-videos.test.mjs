// Page videos set in MADP (data/siteVideos.js): MADP's link wins for its page, everything else keeps the built-in video.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChannelLink, parseYouTubeLink, readSiteVideos, setSiteVideos } from '../src/data/siteVideos.js';
import { PAGE_VIDEOS, videoFor, ytChannel, YT_CHANNEL } from '../src/data/videos.js';

const page = (rows) => ({ key: 'site-videos', body: [{ table: { head: ['Page', 'YouTube link'], rows } }] });

test('YouTube links in every common form, and nothing else', () => {
  assert.deepEqual(parseYouTubeLink('https://youtu.be/9WwyCMOozsQ?t=30'), { id: '9WwyCMOozsQ', start: 30 });
  assert.deepEqual(parseYouTubeLink('https://www.youtube.com/watch?v=9WwyCMOozsQ'), { id: '9WwyCMOozsQ', start: 0 });
  assert.equal(parseYouTubeLink('https://www.youtube.com/shorts/9WwyCMOozsQ').id, '9WwyCMOozsQ');
  assert.equal(parseYouTubeLink('9WwyCMOozsQ').id, '9WwyCMOozsQ');
  for (const bad of ['', 'https://vimeo.com/123', 'javascript:alert(1)', 'https://evil.com/watch?v=9WwyCMOozsQ', 'not a link']) assert.equal(parseYouTubeLink(bad), null, bad);
  assert.equal(parseChannelLink('https://youtube.com/@Turn2Opinion/'), 'https://www.youtube.com/@Turn2Opinion');
  assert.equal(parseChannelLink('https://evil.com/@x'), '');
});

test('nothing from MADP: every page keeps its built-in video', () => {
  setSiteVideos(null);
  for (const v of PAGE_VIDEOS) assert.equal(videoFor(v.path), v.match === 'prefix' ? videoFor(v.path) : v);
  assert.equal(ytChannel(), YT_CHANNEL);
});

test("MADP's link replaces only its own page; bad rows are ignored", () => {
  setSiteVideos(readSiteVideos(page([
    ['/', 'https://youtu.be/9WwyCMOozsQ'],
    ['/how-it-works', 'https://example.com/not-youtube'],
    ['/faq/', ''],
    ['channel', 'https://www.youtube.com/@Turn2OpinionNew'],
  ])));
  const home = videoFor('/');
  assert.equal(home.yt, '9WwyCMOozsQ');
  assert.equal(home.template, PAGE_VIDEOS[0].template);
  assert.equal(videoFor('/'), home, 'same object on every render');
  assert.equal(videoFor('/how-it-works/').yt, '');
  assert.equal(videoFor('/faq/').yt, '');
  assert.equal(ytChannel(), 'https://www.youtube.com/@Turn2OpinionNew');
  setSiteVideos(null);
  assert.equal(videoFor('/').yt, '');
});
