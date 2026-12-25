import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readLink } from './links.ts';

const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9-_gXc';

for (const link of [
  VIDEO,
  'https://youtube.com/watch?v=dQw4w9-_gXc',
  'https://m.youtube.com/watch?v=dQw4w9-_gXc',
  'https://WWW.YouTube.com/watch?v=dQw4w9-_gXc',
  'https://www.youtube.com./watch?v=dQw4w9-_gXc',
  'https://www.youtube.com/watch?app=desktop&v=dQw4w9-_gXc&t=42s&list=PL123#comments',
  'https://youtu.be/dQw4w9-_gXc',
  'https://youtu.be/dQw4w9-_gXc?si=share&t=3',
  'https://www.youtube.com/shorts/dQw4w9-_gXc',
  'https://youtube.com/shorts/dQw4w9-_gXc/?feature=share',
  `  ${VIDEO}\n`,
]) {
  test(`${JSON.stringify(link)} is the video`, () => {
    assert.deepEqual(readLink(link), { kind: 'youtube', canonical_url: VIDEO });
  });
}

for (const link of [
  'https://music.youtube.com/watch?v=dQw4w9-_gXc',
  'https://www.youtube.com/',
  'https://www.youtube.com/@somebody',
  'https://www.youtube.com/playlist?list=PL123',
  'https://www.youtube.com/watch',
  'https://www.youtube.com/watch?v=tooshort',
  'https://www.youtube.com/watch?v=dQw4w9-_gXcX',
  'https://www.youtube.com/watch?v=dQw4w9%20_gXc',
  'https://youtu.be/',
  'https://youtu.be/dQw4w9-_gX',
  'https://www.youtube.com/shorts/',
]) {
  test(`${link} is no video`, () => {
    assert.match(JSON.stringify(readLink(link)), /does not lead to one video/);
  });
}

for (const [link, canonical_url] of [
  ['HTTPS://Blog.Example.COM/Pancakes', 'https://blog.example.com/Pancakes'],
  ['https://blog.example.com', 'https://blog.example.com/'],
  ['https://blog.example.com:443/a', 'https://blog.example.com/a'],
  ['https://blog.example.com./a', 'https://blog.example.com/a'],
  ['https://blog.example.com/a#step-3', 'https://blog.example.com/a'],
  [
    'https://blog.example.com/a?utm_source=x&id=7&UTM_Medium=y&fbclid=1&gclid=2',
    'https://blog.example.com/a?id=7',
  ],
  ['https://blog.example.com/a?utm_source=x', 'https://blog.example.com/a'],
  ['https://blog.example.com/a?q=a+b%20c&flag', 'https://blog.example.com/a?q=a+b%20c&flag'],
  ['https://blog.example.com/a?my_utm_x=1', 'https://blog.example.com/a?my_utm_x=1'],
  ['https://blog.example.com/a/', 'https://blog.example.com/a'],
  ['https://blog.example.com/a//?id=7', 'https://blog.example.com/a?id=7'],
  ['https://blog.example.com/?p=123', 'https://blog.example.com/?p=123'],
  ['https://notyoutube.com/watch?v=dQw4w9-_gXc', 'https://notyoutube.com/watch?v=dQw4w9-_gXc'],
  ['https://nottiktok.com/', 'https://nottiktok.com/'],
] as const) {
  test(`${link} is the page ${canonical_url}`, () => {
    assert.deepEqual(readLink(link), { kind: 'web', canonical_url });
  });
}

const REEL = 'https://www.facebook.com/reel/100200300400500';

for (const [link, canonical_url] of [
  [REEL, REEL],
  [`${REEL}/?fs=e&rdid=abc&share_url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fr%2Fabc%2F`, REEL],
  ['https://facebook.com/reel/100200300400500#x', REEL],
  ['https://m.facebook.com/reel/100200300400500/', REEL],
  ['https://EN-GB.Facebook.com./reel/100200300400500', REEL],
  ['https://www.facebook.com/reels/100200300400500/', REEL],
  ['https://fb.com/reel/100200300400500', REEL],
  ['https://www.fb.com/reel/100200300400500/?fs=e', REEL],
  ['https://fb.com/share/r/1AbCdEfGhI/', 'https://www.facebook.com/share/r/1AbCdEfGhI'],
  ['https://www.facebook.com/watch/?v=100200300400500&ref=sharing', REEL],
  ['https://www.facebook.com/video.php?v=100200300400500', REEL],
  ['https://www.facebook.com/cook.example/videos/100200300400500/', REEL],
  ['https://www.facebook.com/cook.example/videos/lentil-soup/100200300400500/', REEL],
  [
    'https://m.facebook.com/share/r/1AbCdEfGhI/?mibextid=xyz',
    'https://www.facebook.com/share/r/1AbCdEfGhI',
  ],
  ['https://www.facebook.com/share/v/1AbCdEfGhI/', 'https://www.facebook.com/share/v/1AbCdEfGhI'],
  ['https://fb.watch/aBc-1_2/?mibextid=xyz', 'https://fb.watch/aBc-1_2'],
  ['https://fb.watch/v/aBc-1_2/', 'https://fb.watch/v/aBc-1_2'],
] as const) {
  test(`${link} is the reel ${canonical_url}`, () => {
    assert.deepEqual(readLink(link), { kind: 'web', canonical_url });
  });
}

for (const link of [
  'https://www.facebook.com/',
  'https://www.facebook.com/cook.example',
  'https://www.facebook.com/cook.example/videos/',
  'https://www.facebook.com/cook.example/posts/100200300400500',
  'https://www.facebook.com/groups/1/posts/100200300400500',
  'https://www.facebook.com/share/p/1AbCdEfGhI/',
  'https://www.facebook.com/share/r/',
  'https://www.facebook.com/reel/',
  'https://www.facebook.com/reel/abc',
  'https://www.facebook.com/reel/0100200300400500',
  'https://www.facebook.com/watch/?v=0100200300400500',
  'https://www.facebook.com/watch/',
  'https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F100200300400500',
  'https://fb.watch/',
  'https://fb.watch/v/',
  'https://fb.com/cook.example',
]) {
  test(`${link} is no reel`, () => {
    assert.match(JSON.stringify(readLink(link)), /does not lead to one reel or video/);
  });
}

test('a site whose name only ends like Facebook’s is a page', () => {
  for (const host of ['notfacebook.com', 'notfb.com']) {
    const canonical_url = `https://${host}/reel/100200300400500`;
    assert.deepEqual(readLink(canonical_url), { kind: 'web', canonical_url });
  }
});

for (const link of [
  'https://www.tiktok.com/@cook/video/123',
  'https://vm.tiktok.com/abc/',
  'https://tiktok.com./x',
  'https://www.instagram.com/reel/abc/',
  'https://instagr.am/p/abc',
]) {
  test(`${link} does not work yet`, () => {
    assert.match(
      JSON.stringify(readLink(link)),
      /Links from TikTok and Instagram do not work yet\./,
    );
  });
}

for (const link of [
  '',
  'pancakes',
  'blog.example.com/a',
  'http://blog.example.com/a',
  'http://www.youtube.com/watch?v=dQw4w9-_gXc',
  'javascript:alert(1)',
  'file:///etc/passwd',
  'https://',
  'https://ada:secret@blog.example.com/',
  'https://blog.example.com:8443/',
]) {
  test(`${JSON.stringify(link)} is no link`, () => {
    assert.match(JSON.stringify(readLink(link)), /starting with https/);
  });
}
