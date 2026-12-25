import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pageFromFacebook } from './facebook-page.ts';

const CAPTION = `Lentil soup for a cold day 🍲

INGREDIENTS
• 200 g red lentils
• 1 l stock & a pinch of "smoked" salt

1. Simmer everything | stir now and then
2. Blend

#soup`;
const CUT_CAPTION = 'Lentil soup for a cold day 🍲\n\nINGREDIENTS\n• 200 g red...';
const PAGE_ADDRESS = 'https://www.facebook.com/cook.example/videos/lentil-soup/100200300400500/';

const escape = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('🍲', '&#x1f372;')
    .replaceAll('•', '&#x2022;');

function facebookHtml(
  properties: { title?: string; description?: string; url?: string },
  owners: string[] = [],
): string {
  const tags = Object.entries(properties).map(
    ([name, value]) => `<meta property="og:${name}" content="${escape(value)}" />`,
  );
  return `<!DOCTYPE html><html><head><title>Facebook</title>${tags.join('')}</head>
    <body><div>Log in</div><script>{"message":"not this"}</script>
    ${owners.map((name) => `<script>{"video_owner":{"__typename":"User","id":"1","__isActor":"User","name":${JSON.stringify(name)}}}</script>`).join('')}</body></html>`;
}

const READ_CAPTION = `Lentil soup for a cold day 🍲
INGREDIENTS
• 200 g red lentils
• 1 l stock & a pinch of "smoked" salt
1. Simmer everything | stir now and then
2. Blend
#soup`;

for (const [name, start] of [
  ['counts of views and reactions', '8.2M views · 135K reactions | '],
  ['counts in another language', '8,2 M de vistas · 135 mil reacciones | '],
  ['nothing', ''],
] as const) {
  test(`gives the whole caption and its creator when ${name} come before it`, () => {
    const html = facebookHtml({
      title: `${start}${CAPTION} | Cook Example `,
      description: CUT_CAPTION,
      url: PAGE_ADDRESS,
    });
    assert.deepEqual(pageFromFacebook(html), {
      text: READ_CAPTION,
      title: null,
      author_name: 'Cook Example',
      author_url: 'https://www.facebook.com/cook.example',
    });
  });
}

test('a short caption is not cut off in the description either', () => {
  const html = facebookHtml({
    title: '12 views | Toast. | Cook Example',
    description: 'Toast.',
    url: PAGE_ADDRESS,
  });
  assert.equal(pageFromFacebook(html).text, 'Toast.');
});

for (const [caption, description, text] of [
  ['Toast.\nMix.\n', 'Toast.\nMix.', 'Toast.\nMix.'],
  ['Toast | jam.\nMix.\n', 'Toast | jam.\nMix.', 'Toast | jam.\nMix.'],
  ['Toast | jam.\nMix.\n', 'Toast...', 'Toast | jam.\nMix.'],
] as const) {
  test(`the creator comes after ${JSON.stringify(caption)}, begun as ${JSON.stringify(description)}`, () => {
    const page = pageFromFacebook(
      facebookHtml({ title: `9 views | ${caption} | Cook Example`, description }),
    );
    assert.deepEqual([page.text, page.author_name], [text, 'Cook Example']);
  });
}

test('a caption with no creator after it is kept whole', () => {
  const page = pageFromFacebook(
    facebookHtml({ title: 'Toast | jam.', description: 'Toast | jam.' }),
  );
  assert.deepEqual([page.text, page.author_name], ['Toast | jam.', null]);
});

for (const [owners, text, author_name] of [
  [['Other Cook', 'Cook "Ex" | Example '], 'Toast | jam.', 'Cook "Ex" | Example'],
  [['Example', 'Cook "Ex" | Example'], 'Toast | jam.', 'Cook "Ex" | Example'],
  [['Other Cook'], 'Toast | jam. | Cook "Ex"', 'Example'],
] as const) {
  test(`the creator is ${author_name} when the page names ${owners.join(' and ')}`, () => {
    const title = 'Toast | jam. | Cook "Ex" | Example ';
    const page = pageFromFacebook(facebookHtml({ title, description: 'Toast...' }, [...owners]));
    assert.deepEqual([page.text, page.author_name], [text, author_name]);
  });
}

for (const [name, properties] of Object.entries({
  'asks for a sign-in': {
    title: 'Log in or sign up to view',
    description: 'See posts, photos and more on Facebook.',
  },
  'has no caption': { title: '12 views · 3 reactions | Cook Example', url: PAGE_ADDRESS },
  'has an empty description': { title: '12 views | Cook Example', description: '' },
  'says nothing of itself': {},
})) {
  test(`there is no text on a page that ${name}`, () => {
    assert.equal(pageFromFacebook(facebookHtml(properties)).text, '');
  });
}

for (const address of [
  undefined,
  'https://www.facebook.com/reel/100200300400500/',
  'https://www.facebook.com/watch/?v=100200300400500',
  'https://bad.example.com/cook.example/videos/100200300400500/',
  'javascript:alert(1)',
]) {
  test(`the creator has no address when the page gives ${address} as its own`, () => {
    const html = facebookHtml({
      title: 'Toast. | Cook Example',
      description: 'Toast.',
      ...(address && { url: address }),
    });
    const { author_name, author_url } = pageFromFacebook(html);
    assert.deepEqual([author_name, author_url], ['Cook Example', null]);
  });
}

test('a caption has the limit of any page', () => {
  const caption = 'a'.repeat(40_000);
  const html = facebookHtml({ title: `${caption} | Cook Example`, description: 'aaaa...' });
  assert.equal(pageFromFacebook(html).text.length, 30_000);
});

for (const piece of [
  '<meta ',
  '<meta property="og:title" ',
  '<meta content="',
  '" | "',
  '&',
  '"video_owner":{',
]) {
  test(
    `a page of nothing but ${JSON.stringify(piece)} is read in good time`,
    { timeout: 5000 },
    () => {
      pageFromFacebook(piece.repeat((1024 * 1024) / piece.length));
    },
  );
}
