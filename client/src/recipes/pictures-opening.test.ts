import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { PicturesNotOpenedError, type Picked } from '../pictures/index.ts';
import { openScreen, PANCAKES, refusal, smallPictures, smallServer } from '../testing/index.ts';
import { AddRecipeScreen } from './index.ts';

type Waiting = Parameters<typeof smallPictures>[0];

async function openPictures(waiting: Waiting) {
  const server = smallServer();
  const pictures = smallPictures(waiting);
  const opening = { token: 'token-1', server, pictures };
  const screen = await openScreen(createElement(AddRecipeScreen), opening);
  await screen.press('Use pictures');
  return { ...screen, server, asked: pictures.asked };
}

/** Pictures that are open only when a test says so. */
function slowly(jpegs_base64: string[]) {
  let open = () => {};
  const opening = new Promise<Partial<Picked>>((resolve) => {
    open = () => resolve({ jpegs_base64 });
  });
  return { opening, open: () => open() };
}

const WAIT = 'You can have the recipe read once the pictures are open.';

test('the recipe cannot be read before every chosen picture is open', async () => {
  const { opening, open } = slowly(['BBBB']);
  const screen = await openPictures([{ jpegs_base64: ['AAAA'] }, opening]);
  const { press, text, isDisabled, server, catchUp } = screen;
  await press('Choose pictures');
  assert.ok(!isDisabled('Read the recipe') && !text().includes('Opening…'));

  await press('Choose pictures');
  assert.ok(text().includes('Opening…') && text().includes(WAIT));
  for (const label of ['Read the recipe', 'Choose pictures', 'Take a picture']) {
    assert.ok(isDisabled(label), label);
  }
  assert.ok(isDisabled('Remove picture 1'));

  open();
  await catchUp();
  assert.ok(!text().includes('Opening…') && !text().includes(WAIT));
  assert.ok(!isDisabled('Read the recipe') && !isDisabled('Choose pictures'));
  await press('Read the recipe');
  const sent = server.writes()[0]?.body as { pictures: string[] };
  assert.deepEqual(sent.pictures, ['AAAA', 'BBBB']);
});

test('looking at another way while pictures open lets no more than four be added', async () => {
  const { opening, open } = slowly(['AAAA', 'BBBB', 'CCCC', 'DDDD']);
  const more = { jpegs_base64: ['EEEE', 'FFFF', 'GGGG', 'HHHH'] };
  const screen = await openPictures([opening, more]);
  const { press, text, isDisabled, asked, catchUp } = screen;
  await press('Choose pictures');
  await press('Paste text');
  assert.ok(!isDisabled('Read the recipe'), 'text does not wait for pictures');
  await press('Use pictures');
  assert.ok(text().includes('Opening…'));
  assert.ok(isDisabled('Choose pictures') && isDisabled('Read the recipe'));
  await press('Choose pictures');
  assert.deepEqual(asked, [4]);

  open();
  await catchUp();
  assert.equal(screen.pictures().length, 4);
  assert.ok(text().includes('4 pictures. That is as many as one recipe can have.'));
});

test('a device that gives more pictures than it was asked for adds only what there is room for', async () => {
  const screen = await openPictures([
    { jpegs_base64: ['AAAA', 'BBBB', 'CCCC'] },
    { jpegs_base64: ['DDDD', 'EEEE'], left_out_count: 1 },
  ]);
  await screen.press('Choose pictures');
  await screen.press('Choose pictures');
  assert.deepEqual(
    screen.pictures().map(({ src }) => src?.slice(-4)),
    ['AAAA', 'BBBB', 'CCCC', 'DDDD'],
  );
  assert.ok(screen.text().includes('2 more were left out.'));
});

test('while the recipe is read, the pictures and the note stay as they were sent', async () => {
  const screen = await openPictures([{ jpegs_base64: ['AAAA'] }]);
  const { press, isDisabled, field, server, catchUp } = screen;
  let finish = () => {};
  server.box.read = () => new Promise((resolve) => (finish = () => resolve(PANCAKES)));
  await press('Choose pictures');
  const buttons = ['Read the recipe', 'Choose pictures', 'Take a picture', 'Remove picture 1'];
  assert.ok(buttons.every((label) => !isDisabled(label)));
  assert.equal(field('Where it is from (optional)').editable, true);

  await press('Read the recipe');
  assert.deepEqual(
    buttons.filter((label) => !isDisabled(label)),
    [],
  );
  assert.equal(field('Where it is from (optional)').editable, false);
  finish();
  await catchUp();
});

test('words about what was left out go once a picture is removed, or the recipe is read', async () => {
  const LEFT_OUT = 'were left out.';
  for (const next of ['Remove picture 1', 'Read the recipe']) {
    const { press, text } = await openPictures([
      { jpegs_base64: ['AAAA', 'BBBB', 'CCCC', 'DDDD'], left_out_count: 2 },
    ]);
    await press('Choose pictures');
    assert.ok(text().includes(LEFT_OUT));
    await press(next);
    assert.ok(!text().includes(LEFT_OUT), next);
  }
});

test('words about a missing picture go as soon as one is being opened', async () => {
  const MISSING = 'Take or choose a picture first.';
  const { opening, open } = slowly(['AAAA']);
  const { press, text, catchUp } = await openPictures([opening]);
  await press('Read the recipe');
  assert.ok(text().includes(MISSING));
  await press('Choose pictures');
  assert.ok(text().includes('Opening…') && !text().includes(MISSING));
  open();
  await catchUp();
  assert.ok(!text().includes(MISSING));
});

test('the words of a refusal go once a picture is removed, or the note is changed', async () => {
  const REFUSED = 'Those pictures show food, but no written recipe.';
  const screen = await openPictures([{ jpegs_base64: ['AAAA', 'BBBB'] }]);
  const { press, type, text, server } = screen;
  server.box.read = async () => refusal(422, REFUSED);
  await press('Choose pictures');
  for (const change of [
    () => press('Remove picture 1'),
    () => type('Where it is from (optional)', 'A book'),
  ]) {
    await press('Read the recipe');
    assert.ok(text().includes(REFUSED));
    await change();
    assert.ok(!text().includes(REFUSED));
  }
});

test('words about a missing link or text go once something is typed, or another way is looked at', async () => {
  const { press, type, text } = await openPictures([]);
  for (const [way, label, words] of [
    ['Paste a link', 'Link', 'Paste a link first.'],
    ['Paste text', 'The recipe', 'Paste the recipe first.'],
  ] as const) {
    await press(way);
    await press('Read the recipe');
    assert.ok(text().includes(words));
    await type(label, 'a');
    assert.ok(!text().includes(words));
    await type(label, '');
    await press('Read the recipe');
    await press('Use pictures');
    assert.ok(!text().includes(words));
  }
});

test('after a picture is removed the keyboard is at the next one, or at choosing', async () => {
  const { press, focusedLabel } = await openPictures([{ jpegs_base64: ['AAAA', 'BBBB', 'CCCC'] }]);
  await press('Choose pictures');
  await press('Remove picture 2');
  assert.equal(focusedLabel(), 'Remove picture 2');
  await press('Remove picture 2');
  assert.equal(focusedLabel(), 'Remove picture 1');
  await press('Remove picture 1');
  assert.equal(focusedLabel(), 'Choose pictures');
});

test('where an iPhone opens none because one failed, it says so and what to try', async () => {
  const { press, text } = await openPictures([new PicturesNotOpenedError()]);
  await press('Choose pictures');
  const NONE_ADDED = 'A picture could not be opened, so none was added.';
  assert.ok(text().includes(`${NONE_ADDED} Try again, one at a time if you chose several.`));
});
