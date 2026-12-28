import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { RecipeScreen } from '../recipes/index.ts';
import {
  BIG_ONE,
  DESKTOP_WIDTH,
  memoryStorage,
  openScreen,
  refusal,
  smallBrowser,
  smallServer,
} from '../testing/index.ts';
import { PublicRecreationScreen } from './index.ts';

const MARK =
  'Written by AI, modelled on the Big One by Example Burger. It is not the maker’s own recipe.';

async function openPublic({ token, tier }: { token?: string; tier?: 'admin' } = {}) {
  const server = smallServer();
  server.box.recreations.push(BIG_ONE);
  if (tier) Object.assign(server.box.allowance, { tier, uses_allowed: null, uses_left: null });
  const texts = new Map<string, string>();
  const screen = await openScreen(createElement(PublicRecreationScreen), {
    ...{ server, browser: smallBrowser(), storage: memoryStorage(texts) },
    params: { recreation_id: BIG_ONE.recreation_id },
    ...(token && { token }),
  });
  return { server, texts, ...screen };
}

test('anybody can read a recreation, marked as written by AI and modelled on the dish', async () => {
  const { text, server, links, hasButton } = await openPublic();
  for (const words of ['Homemade Big One', MARK, 'minced beef', 'until no pink is left']) {
    assert.ok(text().includes(words), words);
  }
  assert.deepEqual(
    server.requests.map(({ token }) => token),
    [null],
  );
  for (const href of ['/privacy', '/'])
    assert.ok(
      links().some((link) => link.href === href),
      href,
    );
  assert.ok(!hasButton('Remove this recipe from the site'));
});

test('a member saves it for no import, and it opens in their box', async () => {
  const { press, server, visited, hasButton, text } = await openPublic({ token: 'token-1' });
  assert.ok(text().includes('Saving it uses none of your imports.'));
  assert.ok(!hasButton('Remove this recipe from the site'));
  await press('Save to my recipe box');
  const { id } = server.box.recipes[0] ?? {};
  assert.deepEqual(server.writes()[0]?.body, { id, recreation_id: BIG_ONE.recreation_id });
  assert.deepEqual(visited, [`push /recipes/${id}`]);
});

test('a visitor is sent to sign up, and the device remembers what they wanted', async () => {
  const { press, visited, texts, server } = await openPublic();
  await press('Save to my recipe box');
  assert.deepEqual(visited, ['push /sign-up']);
  assert.equal(texts.get('wanted_recreation_id'), BIG_ONE.recreation_id);
  assert.deepEqual(server.writes(), []);
});

test('an admin can remove it, once they have said so twice', async () => {
  const { press, server, text } = await openPublic({ token: 'token-1', tier: 'admin' });
  await press('Remove this recipe from the site');
  assert.ok(text().includes('Households that saved it keep their own copy.'));
  assert.deepEqual(server.writes(), []);
  await press('Keep it');
  await press('Remove this recipe from the site');
  await press('Remove it from the site');
  const [sent] = server.writes();
  assert.equal(sent?.method, 'DELETE');
  assert.equal(
    new URL(sent?.url ?? '').pathname,
    `/api/admin/recreations/${BIG_ONE.recreation_id}`,
  );
  assert.ok(text().includes('This recipe is removed now'));
});

test('a removal that fails says so, and the page stays', async () => {
  const { press, server, text } = await openPublic({ token: 'token-1', tier: 'admin' });
  await press('Remove this recipe from the site');
  server.failure = () => refusal(500, 'Something went wrong on the server.');
  await press('Remove it from the site');
  assert.ok(text().includes('Something went wrong on the server.'));
  assert.ok(text().includes(MARK) && !text().includes('This recipe is removed now'));
});

test('another recreation opened where one was removed is shown', async () => {
  const { press, server, text, setParams } = await openPublic({ token: 'token-1', tier: 'admin' });
  const recreation_id = 'cccccccc-0000-4000-8000-000000000002';
  server.box.recreations.push({ ...BIG_ONE, recreation_id, dish_name: 'Omelette' });
  await press('Remove this recipe from the site');
  await press('Remove it from the site');
  assert.ok(text().includes('This recipe is removed now'));
  await setParams({ recreation_id });
  assert.ok(text().includes('modelled on the Omelette by Example Burger'));
});

test('a page that could not be loaded is not said to be gone', async () => {
  const server = smallServer();
  server.failure = () => refusal(500, 'Something went wrong on the server.');
  const params = { recreation_id: BIG_ONE.recreation_id };
  const { text } = await openScreen(createElement(PublicRecreationScreen), { server, params });
  assert.ok(text().includes('Something went wrong on the server.'));
  assert.ok(!text().includes('not available'));
});

test('one that is removed or was never there is not available', async () => {
  const params = { recreation_id: BIG_ONE.recreation_id };
  const opening = { server: smallServer(), params };
  const { text } = await openScreen(createElement(PublicRecreationScreen), opening);
  assert.ok(text().includes('This recipe is not available'));
});

test('a wide window keeps the ingredients beside the steps', async () => {
  const { hasRow, resize } = await openPublic();
  await resize(DESKTOP_WIDTH);
  assert.ok(hasRow('Ingredients', 'Steps'));
});

test('a household’s recipe keeps the mark, and is shared by its public page until that is removed', async () => {
  const { server, press } = await openPublic({ token: 'token-1' });
  await press('Save to my recipe box');
  const recipe_id = server.box.recipes[0]?.id ?? '';
  const browser = smallBrowser();
  const opening = { token: 'token-1', server, browser, params: { recipe_id } };
  const kept = await openScreen(createElement(RecipeScreen), opening);
  assert.ok(kept.text().includes(MARK));
  await kept.press('Share');
  const address = `https://example.test/recreations/${BIG_ONE.recreation_id}`;
  assert.deepEqual(browser.copied, [address]);

  server.box.recreations = [];
  const removed = await openScreen(createElement(RecipeScreen), opening);
  assert.ok(removed.text().includes(MARK) && !removed.hasButton('Share'));
});

test('a dish that is nobody’s is named alone', async () => {
  const server = smallServer();
  server.box.recreations.push({ ...BIG_ONE, dish_name: 'Omelette', maker_name: null });
  const params = { recreation_id: BIG_ONE.recreation_id };
  const { text } = await openScreen(createElement(PublicRecreationScreen), { server, params });
  assert.ok(text().includes('Written by AI, modelled on this dish: Omelette.'));
  assert.ok(!text().includes('maker'));
});

test('a dish whose name begins with an article is not given two', async () => {
  const server = smallServer();
  server.box.recreations.push({ ...BIG_ONE, dish_name: 'The Big One' });
  const params = { recreation_id: BIG_ONE.recreation_id };
  const { text } = await openScreen(createElement(PublicRecreationScreen), { server, params });
  assert.ok(text().includes(MARK));
});

test('only an id is taken for the recreation somebody wanted', async () => {
  for (const [kept, wanted] of [
    [BIG_ONE.recreation_id, BIG_ONE.recreation_id],
    ['../settings', ''],
    [`${BIG_ONE.recreation_id}/x`, ''],
  ] as const) {
    const storage = memoryStorage(new Map([['wanted_recreation_id', kept]]));
    const { services } = await openScreen(createElement('p'), { storage });
    assert.equal(services.wanted_recreation_id.get(), wanted);
  }
});
