import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  DESKTOP_WIDTH,
  handed_over,
  offline,
  openScreen,
  PANCAKES,
  PHONE_WIDTH,
  smallBrowser,
  smallServer,
  VIDEO,
} from '../testing/index.ts';
import { RecipeScreen } from './index.ts';

type Server = ReturnType<typeof smallServer>;

async function openRecipe(server: Server, recipe_id: string, is_website = true) {
  const browser = smallBrowser();
  const screen = await openScreen(createElement(RecipeScreen), {
    ...{ token: 'token-1', server, params: { recipe_id } },
    ...(is_website && { browser }),
  });
  return { browser, ...screen };
}

test('a typed recipe shows all it says, and has nothing to credit or share', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe();
  const { text, links, hasButton } = await openRecipe(server, id);
  for (const words of [
    ...['Pancakes', 'Our version: version 1', 'Serves 4 · Cooking 1 h 20 min'],
    ...['200 g  flour', 'salt (a pinch)', '1. Mix everything.', '2. Fry in a hot pan.'],
  ]) {
    assert.ok(text().includes(words), `${words} in ${text()}`);
  }
  assert.ok(!text().includes('Where it came from'));
  assert.ok(!hasButton('Share'));
  assert.deepEqual(
    links().map(({ label, href }) => [label, href]),
    [
      ['Recipe box', '/'],
      ['I cooked this', `/recipes/${id}/cook`],
      ['Fork it', `/recipes/${id}/edit`],
      ['Versions (1)', `/recipes/${id}/versions`],
      ['Cookings (0)', `/recipes/${id}/cookings`],
    ],
  );
});

test('a recipe from pictures shows what was said of where it is from, as text, and no share', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe();
  Object.assign(server.box.recipes[0] ?? {}, { where_from: 'https://example.com/book' });
  const { text, links, hasButton } = await openRecipe(server, id);
  assert.ok(text().includes('Where it is from https://example.com/book'));
  assert.ok(!links().some(({ href }) => href === 'https://example.com/book'));
  assert.ok(!hasButton('Share') && !hasButton('https://example.com/book'));
});

test('an imported recipe credits its creator, and leads to them and to the original', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe(undefined, VIDEO);
  const { text, press, browser } = await openRecipe(server, id);
  assert.ok(text().includes('Pancakes in five minutes'));
  await press('By Video Cook');
  await press('Watch the original on YouTube');
  assert.deepEqual(browser.left_for, [VIDEO.creator_url, VIDEO.url]);
});

test('sharing copies the address of the public page, or shows it when it cannot', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe(undefined, VIDEO);
  const { text, press, browser } = await openRecipe(server, id);
  const address = `https://example.test/r/${VIDEO.source_id}`;
  await press('Share');
  assert.deepEqual(browser.copied, [address]);
  assert.ok(text().includes(`Copied ${address}`));
  browser.copyText = () => Promise.reject(new Error('Refused.'));
  await press('Share');
  assert.ok(text().includes(`Copy this address to share it: ${address}`));
});

test('the iPhone app shares through the system, opens links there, and has no player', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe(undefined, VIDEO);
  const { press, hasButton } = await openRecipe(server, id, false);
  await press('Share');
  await press('Watch the original on YouTube');
  assert.deepEqual(handed_over.shared, [`https://example.test/r/${VIDEO.source_id}`]);
  assert.deepEqual(handed_over.opened, [VIDEO.url]);
  assert.ok(!hasButton('Play the video here'));
});

test('a recipe whose source was taken down keeps its credit, and cannot be shared', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe(undefined, { ...VIDEO, is_hidden: true });
  const { text, hasButton } = await openRecipe(server, id);
  assert.ok(text().includes('Pancakes in five minutes'));
  assert.ok(!hasButton('Share'));
});

for (const [press_label, state, words] of [
  ['Done: Less salt', 'done', 'Marked as done.'],
  ['Dismiss: Less salt', 'dismissed', 'Dismissed.'],
] as const) {
  test(`a note for next time that is ${state} goes, and one press brings it back`, async () => {
    const server = smallServer();
    const { id } = server.box.seedRecipe();
    const cooking = server.box.seedCooking(id, { next_time_note: 'Less salt' });
    const { text, press, passTime, hasButton } = await openRecipe(server, id);
    assert.ok(text().includes('To try this time Less salt From January 2, 2026'));
    await press(press_label);
    assert.equal(cooking.next_time_state, state);
    assert.ok(text().includes(words) && !text().includes('Less salt'));

    await press('Undo');
    assert.equal(cooking.next_time_state, 'open');
    assert.ok(text().includes('Less salt') && !hasButton('Undo'));

    await press(press_label);
    await passTime(10_000);
    assert.ok(!hasButton('Undo'));
    assert.equal(cooking.next_time_state, state);
  });
}

test('a note that could not be put away stays, and says why', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe();
  server.box.seedCooking(id, { next_time_note: 'Less salt' });
  const { text, press, hasButton } = await openRecipe(server, id);
  server.failure = offline;
  await press('Done: Less salt');
  assert.ok(text().includes('Less salt') && text().includes('cannot be reached'));
  assert.ok(!hasButton('Undo'));
});

test('a recipe is removed only after a second press', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe();
  const { text, press, visited } = await openRecipe(server, id);
  await press('Remove from our box');
  assert.ok(text().includes('cannot be undone'));
  assert.equal(server.box.recipes.length, 1);
  await press('Remove it for good');
  assert.equal(server.box.recipes.length, 0);
  assert.deepEqual(visited, ['dismissTo /']);
});

test('our version is checked from the recipe itself, and another version starts unchecked', async () => {
  const server = smallServer();
  const { id, version_id } = server.box.seedRecipe();
  const { text, press, passTime } = await openRecipe(server, id);
  await press('Check this version');
  const [{ url } = assert.fail()] = server.writes();
  assert.ok(url.endsWith(`/api/recipes/${id}/versions/${version_id}/check`));
  assert.ok(text().includes('Nothing found.'));

  server.box.seedVersion(id, 'Less salt');
  await passTime(30_000);
  assert.ok(text().includes('Our version: version 2') && !text().includes('Nothing found.'));
});

test('a recipe that is not in the box says so', async () => {
  const { text } = await openRecipe(smallServer(), 'nothing');
  assert.ok(text().includes('That recipe is not in your recipe box.'));
});

test('a wide window keeps the ingredients in view beside the steps, the video beside both', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe(undefined, VIDEO);
  server.box.seedCooking(id, { next_time_note: 'Less salt' });
  const { hasRow, keptInView, text, links, resize } = await openRecipe(server, id);
  const phone = { text: text(), links: links() };
  assert.ok(!hasRow('Ingredients', 'Steps'));
  assert.deepEqual(keptInView(), []);

  await resize(DESKTOP_WIDTH);
  assert.ok(hasRow('Ingredients', 'Steps', 'Where it came from'));
  assert.ok(hasRow('Our version: version 1 To try this time Less salt', 'I cooked this'));
  assert.deepEqual(keptInView(), ['Ingredients • 200 g  flour • salt (a pinch)']);
  // The same words and links in the same order, but for the way home, which the bar has.
  assert.equal(text(), phone.text.replace('Recipe box ', ''));
  assert.deepEqual(links(), phone.links.slice(1));

  await resize(PHONE_WIDTH);
  assert.equal(text(), phone.text);
  assert.ok(!hasRow('Ingredients', 'Steps'));
});

test('the check is below the steps at both widths, and goes on when the window changes', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe({ ...PANCAKES, notes: 'Best warm.' }, VIDEO);
  let letGo = () => {};
  const { check } = server.box;
  server.box.check = async () => {
    await new Promise<void>((resolve) => (letGo = resolve));
    return check();
  };
  const { rowOf, text, press, resize, catchUp } = await openRecipe(server, id);
  assert.match(text(), /Steps .*Best warm\. Check by AI .*Check this version Where it came from/);
  await press('Check this version');

  await resize(DESKTOP_WIDTH);
  const [ingredients, steps, slim] = rowOf('Ingredients', 'Steps', 'Where it came from') ?? [];
  assert.match(
    steps ?? '',
    /Best warm\. Check by AI .*Checking this version\. .*Check this version$/,
  );
  assert.ok(!`${ingredients} ${slim}`.includes('Check by AI'));

  letGo();
  await catchUp();
  assert.ok(rowOf('Ingredients', 'Steps')?.[1]?.includes('Nothing found.'));
  await resize(PHONE_WIDTH);
  assert.ok(rowOf('Ingredients', 'Steps') === undefined && text().includes('Nothing found.'));
});

test('a video goes on when the window crosses into the wide arrangement and back', async () => {
  const server = smallServer();
  const { id } = server.box.seedRecipe(undefined, VIDEO);
  const { press, frames, frameElements, resize } = await openRecipe(server, id);
  await press('Play the video here');
  const [frame] = frameElements();
  assert.equal(frames().length, 1);
  await resize(DESKTOP_WIDTH);
  assert.equal(frameElements()[0], frame);
  await resize(PHONE_WIDTH);
  assert.equal(frameElements()[0], frame);
});
