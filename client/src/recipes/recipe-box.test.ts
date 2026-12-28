import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  BIG_ONE,
  DESKTOP_WIDTH,
  memoryStorage,
  offline,
  openScreen,
  smallServer,
  VIDEO,
} from '../testing/index.ts';
import { RecipeBoxScreen } from './index.ts';

async function openBox(server = smallServer(), storage = memoryStorage()) {
  const opening = { token: 'token-1', server, storage };
  return { server, ...(await openScreen(createElement(RecipeBoxScreen), opening)) };
}

test('an empty box says what it is for, and offers to add a recipe', async () => {
  const { text, links } = await openBox();
  assert.ok(text().includes('what you changed and whether you liked it'));
  assert.deepEqual(links(), [
    { label: 'Add a recipe', href: '/add-recipe' },
    { label: 'Settings', href: '/settings' },
  ]);
});

test('a row says how often a recipe was cooked, how it last went, and what is still to try', async () => {
  const server = smallServer();
  const never_cooked = server.box.seedRecipe();
  const { id } = server.box.seedRecipe({
    title: 'Soup',
    ingredients: [{ name: 'x' }],
    steps: ['y'],
  });
  server.box.seedCooking(id, { verdict: 'fine' });
  server.box.seedCooking(id, { verdict: 'never_again', next_time_note: 'Less salt' });
  const { links } = await openBox(server);
  assert.deepEqual(links().slice(1, 3), [
    {
      label: 'Soup Cooked 2 times · Never again, January 2, 2026 → 1 note for next time',
      href: `/recipes/${id}`,
    },
    { label: 'Pancakes Not cooked yet', href: `/recipes/${never_cooked.id}` },
  ]);
});

test('what another member adds shows within half a minute, and a failure keeps the list', async () => {
  const { text, passTime, server } = await openBox();
  server.box.seedRecipe();
  await passTime(30_000);
  assert.ok(text().includes('Pancakes'));
  server.failure = offline;
  await passTime(30_000);
  assert.ok(text().includes('Pancakes') && text().includes('cannot be reached'));
});

test('a box of more than a page shows the rest on a press, and keeps it on the next read', async () => {
  const server = smallServer();
  for (let number = 1; number <= 51; number += 1) {
    server.box.seedRecipe({
      ...{ title: `Dish ${number}`, ingredients: [{ name: 'x' }], steps: ['y'] },
    });
  }
  const { links, press, passTime, hasButton } = await openBox(server);
  const shows = (title: string) => links().some(({ label }) => label.startsWith(`${title} `));
  assert.ok(shows('Dish 51') && !shows('Dish 1'));
  await press('Show more');
  assert.ok(shows('Dish 1') && !hasButton('Show more'));
  await passTime(30_000);
  assert.ok(shows('Dish 51') && shows('Dish 1'));
});

test('somebody who signed up to save a public recipe is taken back to it, once', async () => {
  const texts = new Map([['wanted_source_id', VIDEO.source_id]]);
  const { visited } = await openBox(smallServer(), memoryStorage(texts));
  assert.deepEqual(visited, [`push /r/${VIDEO.source_id}`]);
  assert.equal(texts.get('wanted_source_id'), '');
  assert.deepEqual((await openBox(smallServer(), memoryStorage(texts))).visited, []);
});

test('somebody who signed up to save a recreation is taken back to it, once', async () => {
  const texts = new Map([['wanted_recreation_id', BIG_ONE.recreation_id]]);
  const { visited } = await openBox(smallServer(), memoryStorage(texts));
  assert.deepEqual(visited, [`push /recreations/${BIG_ONE.recreation_id}`]);
  assert.deepEqual((await openBox(smallServer(), memoryStorage(texts))).visited, []);
});

test('a wide window shows the box as a grid of cards, and a phone as a list', async () => {
  const server = smallServer();
  for (const title of ['Stew', 'Soup', 'Bread', 'Pie']) {
    server.box.seedRecipe({ title, ingredients: [{ name: 'x' }], steps: ['y'] });
  }
  const { hasRow, links, text, resize } = await openBox(server);
  const recipes = ['Pie', 'Bread', 'Soup', 'Stew'];
  const labels = () => links().map(({ label }) => label.replace(' Not cooked yet', ''));
  assert.ok(!hasRow('Pie', 'Bread'));
  assert.deepEqual(labels(), ['Add a recipe', ...recipes, 'Settings']);

  await resize(DESKTOP_WIDTH);
  assert.ok(hasRow(...recipes));
  // The bar across the top has the other two.
  assert.deepEqual(labels(), recipes);
  assert.ok(text().includes('Recipe box'));
});

test('an empty box offers to add a recipe on a wide window too', async () => {
  const { links, resize } = await openBox();
  await resize(DESKTOP_WIDTH);
  assert.deepEqual(links(), [{ label: 'Add a recipe', href: '/add-recipe' }]);
});
