import assert from 'node:assert/strict';
import { test } from 'node:test';

import { instagramHtml, POST_VIDEO_URL } from '../testing/instagram-html.ts';
import { pageFromInstagram } from './instagram-page.ts';

const CREATOR_URL = 'https://www.instagram.com/cook.example';

test('gives the whole caption, its creator and the video', () => {
  const caption = `Lentil soup & "smoked" salt 🍲

INGREDIENTS: 200 g red lentils
1. Simmer <gently>

#soup @cook.example`;
  assert.deepEqual(pageFromInstagram(instagramHtml({ caption, video_url: POST_VIDEO_URL })), {
    text: `Lentil soup & "smoked" salt 🍲
INGREDIENTS: 200 g red lentils
1. Simmer <gently>
#soup @cook.example`,
    title: null,
    author_name: 'Cook Example',
    author_url: CREATOR_URL,
    video: { url: POST_VIDEO_URL, duration_secs: 61.25 },
  });
});

const HARD_CAPTIONS = [
  'Toast.',
  '"Toast": the best',
  'Toast is "the best"',
  'Toast. ',
  'My toast on Instagram: "crunchy"',
  'As cook.example on August 1, 2026: "crunchy" on Instagram: "yes"',
  'Written as &quot; and &amp;lt;',
  'Line one\n\nLine two: "three"\n',
];
const HARD_NAMES = ['Cook Example', 'Cook "Ex" Example', 'Cooks: us', 'Cook on Instagram: "me"'];

for (const has_script_data of [true, false]) {
  const how = has_script_data ? 'with' : 'without';
  for (const full_name of HARD_NAMES) {
    test(`tells ${full_name} from any caption ${how} the page's own data`, () => {
      for (const caption of HARD_CAPTIONS) {
        const page = pageFromInstagram(instagramHtml({ caption, full_name, has_script_data }));
        const words = caption.trim().replaceAll('\n\n', '\n');
        assert.deepEqual([page.text, page.author_name], [words, full_name]);
      }
    });
  }
}

test('without a description the caption starts at the first place it can', () => {
  const caption = 'My toast on Instagram: "crunchy"';
  const html = instagramHtml({ caption, has_script_data: false, tags: { description: undefined } });
  const { text, author_name } = pageFromInstagram(html);
  assert.deepEqual([text, author_name], [caption, 'Cook Example']);
});

test('without a description the name the page gives elsewhere ends where the caption starts', () => {
  const full_name = 'Cook on Instagram: "me"';
  const html = instagramHtml({ full_name, tags: { description: undefined } });
  const { text, author_name } = pageFromInstagram(html);
  assert.deepEqual([text, author_name], ['Toast.', full_name]);
});

for (const url of [
  'https://www.instagram.com/p/Another_One',
  'https://www.instagram.com/cook.example/reel/Another_One/?igsh=abc',
]) {
  test(`a page of one post is not read as ${url}`, () => {
    const html = instagramHtml({ video_url: POST_VIDEO_URL });
    const { text, video } = pageFromInstagram(html, url);
    assert.deepEqual([text, video], ['', null]);
  });
}

test('a page is read as its own post, by any form of its address', () => {
  for (const path of ['p/AbC-12_xYz9', 'cook.example/reel/AbC-12_xYz9/?igsh=abc']) {
    const page = pageFromInstagram(instagramHtml(), `https://www.instagram.com/${path}`);
    assert.equal(page.text, 'Toast.');
  }
});

test('a reel without a caption still has its video and creator', () => {
  const page = pageFromInstagram(instagramHtml({ caption: '', video_url: POST_VIDEO_URL }));
  assert.deepEqual([page.text, page.author_name], ['', 'Cook Example']);
  assert.equal(page.video?.url, POST_VIDEO_URL);
});

test('a photo has no video', () => {
  assert.equal(pageFromInstagram(instagramHtml()).video, null);
});

test('a page without the data for its scripts gives the caption and no video', () => {
  const html = instagramHtml({ video_url: POST_VIDEO_URL, has_script_data: false });
  const { text, video, author_url } = pageFromInstagram(html);
  assert.deepEqual([text, video, author_url], ['Toast.', null, CREATOR_URL]);
});

test('the video of another post is not this one’s', () => {
  const html = instagramHtml({
    video_url: POST_VIDEO_URL,
    tags: { url: 'https://www.instagram.com/cook.example/reel/Another_One/' },
  });
  assert.equal(pageFromInstagram(html).video, null);
});

for (const [duration, duration_secs] of [
  ['PT88.5S', 88.5],
  ['PT35.29433059692383S', 35.29433059692383],
  ['PT1M2S', 62],
  ['PT1H1M2.5S', 3662.5],
  ['PT0H2M0S', 120],
  ['PT', null],
  ['PT0S', null],
  ['P1D', null],
  ['soon', null],
] as const) {
  test(`a video of ${duration} is ${duration_secs} seconds`, () => {
    const page = pageFromInstagram(instagramHtml({ video_url: POST_VIDEO_URL, duration }));
    assert.equal(page.video?.duration_secs, duration_secs);
  });
}

for (const [name, html] of Object.entries({
  'asks for a sign-in': '<title>Login • Instagram</title><p>Log in to continue.</p>',
  'asks for a sign-in in its tags': instagramHtml({
    has_script_data: false,
    tags: { title: 'Login • Instagram', description: 'Welcome back.', url: undefined },
  }),
  'is a profile': instagramHtml({
    has_script_data: false,
    tags: {
      title: 'Cook Example (@cook.example) • Instagram photos and videos',
      description: '10 Followers, 2 Following, 3 Posts',
      url: 'https://www.instagram.com/cook.example/',
    },
  }),
  'does not name its post': instagramHtml({ video_url: POST_VIDEO_URL, tags: { url: undefined } }),
  'names a post elsewhere': instagramHtml({
    tags: { url: 'https://bad.example.com/cook.example/reel/AbC-12_xYz9/' },
  }),
  'has no title': instagramHtml({ has_script_data: false, tags: { title: undefined } }),
})) {
  test(`there is nothing to read on a page that ${name}`, () => {
    const { text, video, author_name } = pageFromInstagram(html);
    assert.deepEqual([text, video ?? null, author_name], ['', null, null]);
  });
}

test('the creator has no address when the page’s own does not name them', () => {
  const url = 'https://www.instagram.com/reel/AbC-12_xYz9/';
  const { author_name, author_url } = pageFromInstagram(instagramHtml({ tags: { url } }));
  assert.deepEqual([author_name, author_url], ['Cook Example', null]);
});

test('a caption has the limit of any page', () => {
  const page = pageFromInstagram(instagramHtml({ caption: 'a'.repeat(40_000) }));
  assert.equal(page.text.length, 30_000);
});

const START = instagramHtml();
for (const piece of [
  '<meta ',
  ' on Instagram: "',
  '<script type="application/json">',
  '<script type="application/json">"AbC-12_xYz9"</script>',
  '[',
  '{"code":',
]) {
  test(`a page full of ${JSON.stringify(piece)} is read in good time`, { timeout: 5000 }, () => {
    const filler = piece.repeat((1024 * 1024) / piece.length);
    pageFromInstagram(START + filler);
    pageFromInstagram(
      instagramHtml({ has_script_data: false, tags: { title: `A${filler}`, description: filler } }),
    );
    pageFromInstagram(`${START}<script type="application/json">"AbC-12_xYz9"${filler}</script>`);
  });
}

test('data nested without end is read in good time', { timeout: 5000 }, () => {
  const nested = `${'['.repeat(400_000)}"AbC-12_xYz9"${']'.repeat(400_000)}`;
  pageFromInstagram(`${START}<script type="application/json">${nested}</script>`);
});
