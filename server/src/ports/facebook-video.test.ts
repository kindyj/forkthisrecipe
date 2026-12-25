import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  facebookHtml,
  PAGE_ADDRESS,
  REEL_HD_URL,
  REEL_ID,
  REEL_URL,
  REEL_VIDEO,
  REEL_VIDEO_URL,
} from '../testing/facebook-html.ts';
import { pageFromFacebook } from './facebook-page.ts';

const OTHER_ID = '600700800900100';
const OTHER_VIDEO = {
  id: OTHER_ID,
  sd_url: REEL_VIDEO_URL.replace('reel', 'other'),
  duration_ms: 9000,
};
const TOAST = { title: '12 views | Toast. | Cook Example', description: 'Toast.' };
const NOTHING = { text: '', title: null, author_name: null, author_url: null, video: null };

for (const [name, videos] of [
  ['before', [REEL_VIDEO, OTHER_VIDEO]],
  ['after', [OTHER_VIDEO, REEL_VIDEO]],
] as const) {
  test(`gives the smaller file and the length of the reel's own video, ${name} another`, () => {
    const { text, video } = pageFromFacebook(
      facebookHtml(TOAST, { videos: [...videos] }),
      REEL_URL,
    );
    assert.deepEqual([text, video], ['Toast.', { url: REEL_VIDEO_URL, duration_secs: 61.25 }]);
  });
}

for (const [name, given, video] of [
  ['only the larger file', { sd_url: null }, { url: REEL_HD_URL, duration_secs: 61.25 }],
  [
    'a larger file of another kind',
    { hd_url: { uri: 1 } },
    { url: REEL_VIDEO_URL, duration_secs: 61.25 },
  ],
  ['no file', { sd_url: null, hd_url: null }, null],
  ['a file that is not https', { sd_url: 'http://video.fbcdn.net/a.mp4', hd_url: null }, null],
  ['a length of nothing', { duration_ms: 0 }, { url: REEL_VIDEO_URL, duration_secs: null }],
] as const) {
  test(`a reel whose page has ${name}`, () => {
    const html = facebookHtml(TOAST, { videos: [{ ...REEL_VIDEO, ...given }, OTHER_VIDEO] });
    assert.deepEqual(pageFromFacebook(html, REEL_URL).video, video);
  });
}

test('the length is unknown when the page gives only another video’s', () => {
  const html = facebookHtml(TOAST, {
    videos: [{ id: REEL_ID, sd_url: REEL_VIDEO_URL }, OTHER_VIDEO],
  });
  assert.deepEqual(pageFromFacebook(html, REEL_URL).video, {
    url: REEL_VIDEO_URL,
    duration_secs: null,
  });
});

test('a reel without a caption has its video and its creator', () => {
  const html = facebookHtml(
    { title: '12 views · 3 reactions | Cook Example' },
    { owners: ['Other Cook', 'Cook Example'], videos: [REEL_VIDEO] },
  );
  assert.deepEqual(pageFromFacebook(html, REEL_URL), {
    ...NOTHING,
    author_name: 'Cook Example',
    author_url: 'https://www.facebook.com/cook.example',
    video: { url: REEL_VIDEO_URL, duration_secs: 61.25 },
  });
});

for (const [name, url] of Object.entries({
  'does not say which reel it is': undefined,
  'names another reel': PAGE_ADDRESS.replace(REEL_ID, OTHER_ID),
  'is of a creator': 'https://www.facebook.com/cook.example',
  'gives an address elsewhere': `https://bad.example.com/reel/${REEL_ID}/`,
  'gives no web address': 'javascript:alert(1)',
})) {
  test(`there is nothing on a page that ${name}`, () => {
    const html = facebookHtml({ ...TOAST, url }, { videos: [REEL_VIDEO, OTHER_VIDEO] });
    assert.deepEqual(pageFromFacebook(html, REEL_URL), NOTHING);
  });
}

for (const address of [
  `${REEL_URL}/?fs=e&rdid=abc`,
  `https://www.facebook.com/watch/?v=${REEL_ID}`,
  `https://www.facebook.com/cook.example/videos/${REEL_ID}/`,
]) {
  test(`the page of a reel is read at ${address}`, () => {
    const html = facebookHtml(TOAST, { videos: [REEL_VIDEO] });
    assert.equal(pageFromFacebook(html, address).video?.url, REEL_VIDEO_URL);
  });
}

test('a page can name its reel in an address with several parameters', () => {
  const html = facebookHtml(
    { ...TOAST, url: `https://www.facebook.com/watch/?x=1&v=${REEL_ID}` },
    { videos: [REEL_VIDEO] },
  );
  assert.ok(html.includes(`?x=1&amp;v=${REEL_ID}`));
  assert.equal(pageFromFacebook(html, REEL_URL).video?.url, REEL_VIDEO_URL);
});
