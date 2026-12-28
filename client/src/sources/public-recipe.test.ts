import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  DESKTOP_WIDTH,
  handed_over,
  holdAnswers,
  memoryStorage,
  offline,
  openScreen,
  refusal,
  smallBrowser,
  smallServer,
  VIDEO,
} from '../testing/index.ts';
import { PublicRecipeScreen } from './index.ts';
import { readVideoId } from './youtube-player.tsx';

async function openPublic({
  token,
  source = VIDEO,
}: { token?: string; source?: typeof VIDEO } = {}) {
  const server = smallServer();
  server.box.sources.push(structuredClone(source));
  const texts = new Map<string, string>();
  const browser = smallBrowser();
  const screen = await openScreen(createElement(PublicRecipeScreen), {
    ...{ server, browser, storage: memoryStorage(texts) },
    params: { source_id: source.source_id },
    ...(token && { token }),
  });
  return { server, texts, browser, ...screen };
}

test('anybody can read a source, with its credit and whose wording it is', async () => {
  const { text, server } = await openPublic();
  for (const words of [
    'This recipe is by Video Cook. It was rewritten by AI from their video.',
    ...['Pancakes in five minutes', 'Fry in a hot pan.', 'Watch the original on YouTube'],
  ]) {
    assert.ok(text().includes(words), words);
  }
  assert.equal(server.requests[0]?.token, null);
});

test('a member saves it by its link, and it opens in their box', async () => {
  const { press, visited, server } = await openPublic({ token: 'token-1' });
  await press('Save to my recipe box');
  const { id } = server.box.recipes[0] ?? {};
  assert.deepEqual(server.writes()[0]?.body, { id, url: VIDEO.url });
  assert.deepEqual(visited, [`push /recipes/${id}`]);
});

test('a visitor is sent to sign up, and the device remembers what they wanted', async () => {
  const { press, visited, texts, server } = await openPublic();
  await press('Save to my recipe box');
  assert.deepEqual(visited, ['push /sign-up']);
  assert.equal(texts.get('wanted_source_id'), VIDEO.source_id);
  assert.deepEqual(server.writes(), []);
});

test('asking for removal needs a reason, takes no address, and hides the page', async () => {
  const { text, type, press, server } = await openPublic();
  await press('Ask for this page to be removed');
  await press('Remove this page');
  assert.ok(text().includes('Write a few words about why.'));
  await type('Why should it be removed?', 'It is my recipe.');
  await type('Your email address', 'ada');
  await press('Remove this page');
  assert.ok(text().includes('Enter a whole email address, or leave it empty.'));
  assert.deepEqual(server.writes(), []);

  await type('Your email address', '');
  await press('Remove this page');
  assert.deepEqual(server.writes()[0]?.body, {
    address: VIDEO.url,
    reason: 'It is my recipe.',
    contact_email: null,
  });
  assert.ok(text().includes('This page is hidden now'));
});

test('“Keep it” takes no press while the removal is out, and a refusal is shown', async () => {
  const server = smallServer();
  server.box.sources.push(structuredClone(VIDEO));
  const held = holdAnswers(server, 'POST');
  const params = { source_id: VIDEO.source_id };
  const { text, type, press, isDisabled, catchUp } = await openScreen(
    createElement(PublicRecipeScreen),
    { server, params },
  );
  await press('Ask for this page to be removed');
  await type('Why should it be removed?', 'It is my recipe.');
  assert.ok(!isDisabled('Keep it'));
  await press('Remove this page');
  assert.ok(isDisabled('Keep it'));

  server.failure = () => refusal(500, 'Something broke.');
  held.letGo();
  await catchUp();
  assert.ok(text().includes('Something broke.'));
  assert.ok(text().includes('Ask for this page to be removed'));
  assert.ok(!isDisabled('Keep it'));
});

test('a hidden or unknown source is not available, and no answer is said to be that', async () => {
  const { text } = await openPublic({ source: { ...VIDEO, is_hidden: true } });
  assert.ok(text().includes('This recipe is not available'));

  const server = smallServer();
  server.failure = offline;
  const params = { source_id: VIDEO.source_id };
  const lost = await openScreen(createElement(PublicRecipeScreen), { server, params });
  assert.ok(lost.text().includes('cannot be reached'));
  assert.ok(!lost.text().includes('not available'));
});

test('an address that is not https is shown as words and leads nowhere', async () => {
  const source = {
    ...VIDEO,
    kind: 'web' as const,
    url: 'javascript:alert(1)',
    creator_url: 'http://plain.example.com/',
  };
  const { text, hasButton } = await openPublic({ source });
  assert.ok(text().includes('By Video Cook') && text().includes('Open the original page'));
  assert.ok(!hasButton('By Video Cook') && !hasButton('Open the original page'));
});

const REELS = [
  {
    name: 'a Facebook reel',
    url: 'https://www.facebook.com/reel/100200300400500',
    creator_url: 'https://www.facebook.com/cook.example',
    original: 'their Facebook reel',
  },
  {
    name: 'an Instagram post',
    url: 'https://www.instagram.com/p/AbC-12_xYz9',
    creator_url: 'https://www.instagram.com/cook.example',
    original: 'their Instagram post',
  },
];

for (const platform of ['website', 'iPhone app'] as const) {
  for (const { name, url, creator_url, original } of REELS) {
    test(`${name} is credited and linked on the ${platform}, with no title or player`, async () => {
      const source = { ...VIDEO, kind: 'web' as const, url, creator_url };
      const server = smallServer();
      server.box.sources.push(source);
      const browser = platform === 'website' ? smallBrowser() : undefined;
      const { text, press, hasButton, frames } = await openScreen(
        createElement(PublicRecipeScreen),
        { server, params: { source_id: source.source_id }, ...(browser && { browser }) },
      );

      assert.ok(text().includes(`by Video Cook. It was rewritten by AI from ${original}.`));
      assert.ok(text().includes('Where it came from'));
      assert.ok(!text().includes(source.title));
      assert.ok(!hasButton('Play the video here'));
      assert.deepEqual(frames(), []);

      handed_over.opened.length = 0;
      await press('By Video Cook');
      await press('Open the original page');
      assert.deepEqual(browser?.left_for ?? handed_over.opened, [creator_url, url]);
    });
  }
}

test('a web page is credited with its title', async () => {
  const source = { ...VIDEO, kind: 'web' as const, url: 'https://blog.example.com/pancakes' };
  const { text } = await openPublic({ source });
  assert.ok(text().includes(source.title));
});

test('a recipe’s words are only ever text', async () => {
  const words = '<a href="https://bad.example.com">https://bad.example.com</a>';
  const source = { ...VIDEO, content: { ...VIDEO.content, description: words } };
  const { text, links } = await openPublic({ source });
  assert.ok(text().includes(words));
  assert.ok(links().every(({ href }) => href?.startsWith('/')));
});

test('only the server’s own form of a video address gives a video to play', () => {
  assert.equal(readVideoId(VIDEO.url), 'abcdefghijk');
  for (const address of [
    `${VIDEO.url}&list=1`,
    'https://www.youtube.com/watch?v=short',
    'https://evil.example.com/watch?v=abcdefghijk',
  ]) {
    assert.equal(readVideoId(address), undefined);
  }
});

test('the privacy policy and the terms are linked beside the removal form', async () => {
  const { press, links } = await openPublic();
  const legalLinks = () =>
    links().filter(({ href }) => href === '/privacy' || href === '/terms').length;
  assert.equal(legalLinks(), 2);
  await press('Ask for this page to be removed');
  assert.equal(legalLinks(), 2);
});

test('a wide window keeps the ingredients in view beside the steps, the credit beside both', async () => {
  const { hasRow, keptInView, text, type, press, field, resize } = await openPublic();
  await press('Ask for this page to be removed');
  await type('Why should it be removed?', 'It is my recipe.');
  const phone_text = text();
  assert.ok(!hasRow('Ingredients', 'Steps'));

  await resize(DESKTOP_WIDTH);
  assert.ok(hasRow('Ingredients', 'Steps', 'Where it came from'));
  assert.ok(hasRow('This recipe is by Video Cook.', 'Save to my recipe box'));
  assert.equal(keptInView().length, 1);
  assert.equal(text(), phone_text);
  assert.equal(field('Why should it be removed?').value, 'It is my recipe.');
});
