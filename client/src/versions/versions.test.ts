import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addVersionRequestSchema } from '@forkthisrecipe/shared';
import { createElement } from 'react';

import { offline, openScreen, PANCAKES, smallServer } from '../testing/index.ts';
import { AddVersionScreen, VersionListScreen, VersionScreen } from './index.ts';

function seed() {
  const server = smallServer();
  const { id: recipe_id, version_id: first_id } = server.box.seedRecipe();
  const second_id = server.box.seedVersion(recipe_id, 'Less salt', {
    ...PANCAKES,
    notes: 'The second.',
  });
  return { server, recipe_id, first_id, second_id };
}

test('the versions are listed newest first, with ours marked', async () => {
  const { server, recipe_id, first_id, second_id } = seed();
  const { links } = await openScreen(createElement(VersionListScreen), {
    ...{ token: 'token-1', server, params: { recipe_id } },
  });
  assert.deepEqual(links().slice(1), [
    {
      label: 'Version 2 · our version Less salt Written by hand, January 2, 2026',
      href: `/recipes/${recipe_id}/versions/${second_id}`,
    },
    {
      label: 'Version 1 How it started. Written by hand, January 2, 2026',
      href: `/recipes/${recipe_id}/versions/${first_id}`,
    },
  ]);
});

test('an older version is read in full and made ours', async () => {
  const { server, recipe_id, first_id } = seed();
  const { text, press, hasButton } = await openScreen(createElement(VersionScreen), {
    ...{ token: 'token-1', server, params: { recipe_id, version_id: first_id } },
  });
  assert.ok(text().includes('Fry in a hot pan.') && !text().includes('This is our version.'));
  await press('Make this our version');
  assert.equal(server.box.recipes[0]?.current_version_id, first_id);
  assert.ok(text().includes('This is our version.') && !hasButton('Make this our version'));
});

async function openWriting() {
  const { server, recipe_id } = seed();
  const screen = await openScreen(createElement(AddVersionScreen), {
    ...{ token: 'token-1', server, params: { recipe_id } },
  });
  return { server, recipe_id, ...screen };
}

test('a version by hand starts from ours, and is saved with a line on what is different', async () => {
  const { text, type, press, field, visited, server, recipe_id } = await openWriting();
  assert.equal(field('Ingredients').value, '200 g flour\nsalt (a pinch)');
  await type('Steps', 'Mix everything.\nFry slowly.');
  await press('Next: check the ingredients');
  await press('Save as our version');
  assert.ok(text().includes('Say in a few words what is different.'));
  await type('What is different?', 'A lower heat');
  await press('Save as our version');

  const newest = server.box.recipes[0]?.versions.at(-1);
  assert.equal(newest?.change_summary, 'A lower heat');
  assert.deepEqual(newest?.content, {
    ...PANCAKES,
    notes: 'The second.',
    steps: ['Mix everything.', 'Fry slowly.'],
  });
  assert.deepEqual(visited, [`dismissTo /recipes/${recipe_id}`]);
});

test('a fork names the version it was made from, whatever is ours by the time it is saved', async () => {
  const { server, recipe_id, first_id } = seed();
  const [recipe] = server.box.recipes;
  assert.ok(recipe);
  recipe.current_version_id = first_id;
  const { type, press, passTime, visited } = await openScreen(createElement(AddVersionScreen), {
    ...{ token: 'token-1', server, params: { recipe_id } },
  });
  server.box.seedVersion(recipe_id, 'Somebody else’s');
  await passTime(30_000);
  await press('Next: check the ingredients');
  await type('What is different?', 'A lower heat');
  await press('Save as our version');

  const [write] = server.writes();
  const { made_from_version_id } = addVersionRequestSchema.parse(write?.body);
  assert.equal(made_from_version_id, first_id);
  assert.deepEqual(visited, [`dismissTo /recipes/${recipe_id}`]);
});

test('a fork of a version that the recipe does not have is refused, and adds none', async () => {
  const { text, type, press, field, visited, server } = await openWriting();
  const [recipe] = server.box.recipes;
  assert.ok(recipe);
  // No route deletes one version, so the test takes ours out of the box itself.
  recipe.versions.pop();
  recipe.current_version_id = recipe.versions[0]?.id ?? '';
  await press('Next: check the ingredients');
  await type('What is different?', 'A lower heat');
  await press('Save as our version');

  assert.ok(text().includes('That version is not in your recipe box.'));
  assert.equal(recipe.versions.length, 1);
  assert.equal(field('What is different?').value, 'A lower heat');
  assert.deepEqual(visited, []);
});

test('what is typed outlives a failure, and what another member saves meanwhile', async () => {
  const { text, type, press, field, passTime, server, recipe_id } = await openWriting();
  await type('Title', 'Our pancakes');
  server.box.seedVersion(recipe_id, 'Somebody else’s');
  await passTime(30_000);
  assert.equal(field('Title').value, 'Our pancakes');
  await press('Next: check the ingredients');
  await type('What is different?', 'The name');
  server.failure = offline;
  await press('Save as our version');
  assert.ok(text().includes('cannot be reached'));
  assert.equal(field('What is different?').value, 'The name');
});
