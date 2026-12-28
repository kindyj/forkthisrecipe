import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { CameraNotAllowedError } from '../pictures/index.ts';
import {
  offline,
  openScreen,
  PANCAKES,
  refusal,
  smallPictures,
  smallServer,
} from '../testing/index.ts';
import { AddRecipeScreen } from './index.ts';

type Waiting = Parameters<typeof smallPictures>[0];

async function openPictures(waiting: Waiting = [], has_camera = true) {
  const server = smallServer();
  const pictures = smallPictures(waiting, has_camera);
  const opening = { token: 'token-1', server, pictures };
  const screen = await openScreen(createElement(AddRecipeScreen), opening);
  await screen.press('Use pictures');
  return { ...screen, server, asked: pictures.asked };
}

const sentBodies = (server: ReturnType<typeof smallServer>) =>
  server.writes().map(({ body }) => body as { id: string; pictures: string[]; where_from: string });

test('pictures taken and chosen are shown, sent in order as one import, and the recipe opens', async () => {
  const screen = await openPictures([
    { jpegs_base64: ['AAAA'] },
    { jpegs_base64: ['BBBB', 'CCCC'] },
  ]);
  const { text, press, type, server, visited, asked } = screen;
  assert.ok(text().includes('Reading a recipe uses one import.'));
  assert.ok(text().includes('Google’s Gemini AI reads what you submit here.'));
  assert.ok(text().includes('are used to read the recipe and are not kept on our server.'));
  assert.ok(
    text().includes('A written recipe is for your household only and gets no public page.'),
  );
  for (const words of [
    'If they show a dish instead, the AI writes its own recipe for something like it, and that one gets a public page.',
    'Or a dish you would like to make.',
    'For a written recipe: a book or a person, for example.',
  ]) {
    assert.ok(text().includes(words), words);
  }
  await press('Take a picture');
  await press('Choose pictures');
  assert.deepEqual(asked, ['camera', 3]);
  assert.deepEqual(
    screen.pictures(),
    ['AAAA', 'BBBB', 'CCCC'].map((jpeg, index) => ({
      words: `Picture ${index + 1}`,
      src: `data:image/jpeg;base64,${jpeg}`,
    })),
  );
  assert.ok(text().includes('3 pictures.'));
  await type('Where it is from (optional)', 'My aunt’s book');
  await press('Read the recipe');

  assert.equal(new URL(server.writes()[0]?.url ?? '').pathname, '/api/recipes/from-pictures');
  const [recipe] = server.box.recipes;
  assert.deepEqual(sentBodies(server), [
    {
      ...{ id: recipe?.id, pictures: ['AAAA', 'BBBB', 'CCCC'], where_from: 'My aunt’s book' },
      may_recreate_dish: true,
    },
  ]);
  assert.deepEqual(visited, [`replace /recipes/${recipe?.id}`]);
});

test('a picture can be taken away, and the others keep their order', async () => {
  const { press, server, text } = await openPictures([{ jpegs_base64: ['AAAA', 'BBBB', 'CCCC'] }]);
  await press('Choose pictures');
  await press('Remove picture 2');
  assert.ok(text().includes('2 pictures.'));
  await press('Read the recipe');
  assert.deepEqual(sentBodies(server)[0]?.pictures, ['AAAA', 'CCCC']);
});

test('at four pictures no more are asked for, and what was too many is said', async () => {
  const { press, hasButton, text } = await openPictures([
    { jpegs_base64: ['AAAA', 'BBBB', 'CCCC', 'DDDD'], left_out_count: 2 },
  ]);
  await press('Choose pictures');
  assert.ok(text().includes('One recipe can have 4 pictures. 2 more were left out.'));
  assert.ok(text().includes('4 pictures. That is as many as one recipe can have.'));
  assert.ok(!hasButton('Choose pictures') && !hasButton('Take a picture'));
  await press('Remove picture 1');
  assert.ok(hasButton('Choose pictures'));
});

test('a file that is no picture is said, and the ones beside it are kept', async () => {
  const { press, text } = await openPictures([{ jpegs_base64: ['AAAA'], unreadable_count: 1 }]);
  await press('Choose pictures');
  assert.ok(text().includes('could not be opened as a picture. Use a JPEG, PNG or WebP picture.'));
  assert.ok(text().includes('1 picture.'));
});

test('without leave to use the camera the member is told where to give it', async () => {
  const { press, text } = await openPictures([new CameraNotAllowedError()]);
  await press('Take a picture');
  assert.ok(text().includes('You can allow it in the iPhone’s Settings'));
});

test('a device without a camera offers only choosing, and nothing is sent without a picture', async () => {
  const { press, hasButton, text, server } = await openPictures([], false);
  assert.ok(!hasButton('Take a picture'));
  await press('Choose pictures');
  assert.ok(text().includes('No pictures yet.'));
  await press('Read the recipe');
  assert.ok(text().includes('Take or choose a picture first.'));
  assert.deepEqual(server.writes(), []);
});

test('while pictures are read it says so, and they cannot be sent twice', async () => {
  const { press, text, server, catchUp, visited } = await openPictures([
    { jpegs_base64: ['AAAA'] },
  ]);
  let finish = () => {};
  server.box.read = () => new Promise((resolve) => (finish = () => resolve(PANCAKES)));
  await press('Choose pictures');
  await press('Read the recipe');
  await press('Read the recipe');
  assert.ok(
    text().includes('Sending the pictures and reading the recipe. This can take two minutes.'),
  );
  assert.equal(server.writes().length, 1);
  finish();
  await catchUp();
  assert.equal(visited.length, 1);
});

for (const [status, words] of [
  [413, 'Those pictures are too large together. Send fewer, or smaller ones.'],
  [422, 'Those pictures could not be read.'],
  [503, 'Too many pictures are being read just now. Try again in a minute.'],
] as const) {
  test(`shows "${words}" as written, and keeps the pictures`, async () => {
    const screen = await openPictures([{ jpegs_base64: ['AAAA'] }]);
    const { press, text, server, visited } = screen;
    server.box.read = async () => refusal(status, words);
    await press('Choose pictures');
    server.box.allowance.uses_left = 2;
    await press('Read the recipe');
    assert.ok(text().includes(words));
    assert.ok(text().includes('2 of 5'), 'the allowance is read again');
    assert.equal(screen.pictures().length, 1);
    assert.deepEqual(visited, []);
  });
}

test('the same pictures sent again keep their id, and changed ones or words get another', async () => {
  const { press, type, text, server } = await openPictures([{ jpegs_base64: ['AAAA', 'BBBB'] }]);
  await press('Choose pictures');
  server.failure = offline;
  await press('Read the recipe');
  assert.ok(text().includes('The server cannot be reached.'));
  await press('Read the recipe');
  await type('Where it is from (optional)', 'A book');
  await press('Read the recipe');
  await press('Remove picture 2');
  await press('Read the recipe');
  const ids = sentBodies(server).map(({ id }) => id);
  assert.equal(ids[0], ids[1]);
  assert.equal(new Set(ids).size, 3);
});

test('the pictures are still there after looking at another way', async () => {
  const screen = await openPictures([{ jpegs_base64: ['AAAA'] }]);
  await screen.press('Choose pictures');
  await screen.press('Paste text');
  assert.equal(screen.pictures().length, 0);
  await screen.press('Use pictures');
  assert.equal(screen.pictures().length, 1);
});
