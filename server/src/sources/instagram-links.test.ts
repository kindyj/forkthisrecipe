import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readLink } from './links.ts';

const POST = 'https://www.instagram.com/p/AbC-12_xYz9';
const SHARED = 'https://www.instagram.com/share';

for (const [link, canonical_url] of [
  [POST, POST],
  [`${POST}/?igsh=abc&img_index=2#x`, POST],
  ['https://www.instagram.com/reel/AbC-12_xYz9/?igsh=abc', POST],
  ['https://www.instagram.com/reels/AbC-12_xYz9/', POST],
  ['https://www.instagram.com/tv/AbC-12_xYz9/', POST],
  ['https://www.instagram.com/cook.example_1/reel/AbC-12_xYz9/', POST],
  ['https://www.instagram.com/cook.example_1/p/AbC-12_xYz9/', POST],
  ['https://instagram.com/reel/AbC-12_xYz9', POST],
  ['https://m.instagram.com/p/AbC-12_xYz9', POST],
  ['https://WWW.Instagram.com./p/AbC-12_xYz9', POST],
  ['https://instagr.am/p/AbC-12_xYz9/', POST],
  ['https://www.instagr.am/reel/AbC-12_xYz9/', POST],
  ['https://www.instagram.com/share/reel/BaC_d-1/?igsh=abc', `${SHARED}/reel/BaC_d-1`],
  ['https://instagram.com/share/p/BaC_d-1', `${SHARED}/p/BaC_d-1`],
  ['https://www.instagram.com/share/BaC_d-1/', `${SHARED}/BaC_d-1`],
] as const) {
  test(`${link} is the post ${canonical_url}`, () => {
    assert.deepEqual(readLink(link), { kind: 'web', canonical_url });
  });
}

for (const link of [
  'https://www.instagram.com/',
  'https://www.instagram.com/cook.example',
  'https://www.instagram.com/cook.example/reels/',
  'https://www.instagram.com/stories/cook.example/1002003004005006007/',
  'https://www.instagram.com/stories/highlights/1002003004005006007/',
  'https://www.instagram.com/explore/tags/soup/',
  'https://www.instagram.com/stories/reel/1002003004005006007/',
  'https://www.instagram.com/stories/p/1002003004005006007/',
  'https://www.instagram.com/explore/p/AbC-12_xYz9/',
  'https://www.instagram.com/explore/reels/AbC-12_xYz9/',
  'https://www.instagram.com/accounts/p/login/',
  'https://www.instagram.com/direct/reel/AbC-12_xYz9/',
  'https://www.instagram.com/reel/p/AbC-12_xYz9/',
  'https://www.instagram.com/reels/audio/',
  'https://www.instagram.com/reels/Audio/',
  'https://www.instagram.com/reel/audio',
  'https://www.instagram.com/cook.example/reels/audio/',
  'https://www.instagram.com/reels/audio/100200300400500/',
  'https://www.instagram.com/accounts/login/?next=%2Freel%2FAbC-12_xYz9%2F',
  'https://www.instagram.com/p/',
  'https://www.instagram.com/p/abc',
  'https://www.instagram.com/p/AbC-12%20xYz9',
  'https://www.instagram.com/p/AbC.12_xYz9',
  `https://www.instagram.com/p/${'a'.repeat(41)}`,
  'https://www.instagram.com/p/AbC-12_xYz9/more',
  'https://www.instagram.com/cook%20example/p/AbC-12_xYz9',
  'https://www.instagram.com/share/',
  'https://www.instagram.com/share/story/BaC_d-1',
  'https://www.instagram.com/share/reel/',
]) {
  test(`${link} is no post`, () => {
    assert.match(JSON.stringify(readLink(link)), /Instagram link does not lead to one post/);
  });
}

test('a site whose name only ends like Instagram’s is a page', () => {
  const canonical_url = 'https://notinstagram.com/p/AbC-12_xYz9';
  assert.deepEqual(readLink(canonical_url), { kind: 'web', canonical_url });
});
