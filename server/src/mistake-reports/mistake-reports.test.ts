import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { addMember } from '../testing/members.ts';
import {
  EGGS,
  FLOUR,
  line,
  MISSED,
  report,
  rereadAs,
  SALT,
  send,
  sharedLines,
  startWithImport,
  usesIn,
  WRONG,
  withLines,
} from '../testing/mistake-reports.ts';
import { jpeg } from '../testing/pictures.ts';
import { PANCAKES, slowDown } from '../testing/recipe-ports.ts';
import {
  importLink,
  PAGE_URL,
  readRecipe,
  refusalOf,
  typeRecipe,
  VIDEO_URL,
} from '../testing/recipes.ts';
import { recreatedRecipe } from '../testing/recreations.ts';

test('a confirmed report changes the source for later imports, in the words read', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  const beaten = line('2', 'eggs', 'beaten');
  rereadAs(server, withLines(line('999 g', 'flour'), beaten));

  const reported = await report(ada, recipe, MISSED);

  assert.equal(reported.outcome, 'confirmed');
  assert.equal(
    reported.message,
    'Your own recipe is corrected. The shared recipe is corrected too.',
  );
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'video', about: VIDEO_URL }]);
  // Only what was reported changes, whatever else the new reading says.
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, beaten]);
  const later = await importLink(addMember(server, 'eve@example.test'));
  assert.deepEqual(later.current_version.content, withLines(FLOUR, SALT, beaten));
  // What another household saved is theirs.
  assert.deepEqual(await readRecipe(bob, bobs), bobs);
});

test("an unconfirmed report changes only the reporter's copy", async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);

  const reported = await report(ada, recipe, WRONG);

  assert.equal(reported.outcome, 'not_confirmed');
  assert.match(reported.message, /^Your own recipe is corrected\. .* did not bear this out/);
  const { current_version, versions } = await readRecipe(ada, recipe);
  assert.deepEqual(reported.recipe.current_version, current_version);
  assert.deepEqual(current_version.content, withLines(line('300 g', 'flour'), SALT));
  assert.equal(current_version.change_summary, 'Corrected the amount of flour');
  assert.equal(current_version.made_by, 'member');
  assert.equal(current_version.made_by_member_id, ada.id);
  assert.equal(versions.length, 2);
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
  assert.deepEqual(await readRecipe(bob, bobs), bobs);
  const later = await importLink(addMember(server, 'eve@example.test'));
  assert.deepEqual(later.current_version.content, PANCAKES);
});

test('the own copy is put right before the AI has answered', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  let copy: unknown;
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    copy = (await readRecipe(ada, recipe)).current_version.content;
    assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT]);
    return read();
  };
  await report(ada, recipe, MISSED);
  assert.deepEqual(copy, withLines(FLOUR, SALT, EGGS));
});

test('a copy that is right already gets no version', async (t) => {
  const { ada, recipe } = await startWithImport(t);
  const content = withLines(line('300 g', 'flour'));
  const body = { id: randomUUID(), content, change_summary: 'More flour' };
  await ada.api('POST', `/recipes/${recipe.id}/versions`, body);
  const reported = await report(ada, recipe, WRONG);
  assert.match(reported.message, /^Your own recipe needed no change\./);
  assert.equal(reported.recipe.versions.length, 2);
});

test('a report sent twice, or while the AI works, is one report and one question', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  slowDown(server.recipe_ai);
  const id = randomUUID();

  const answers = await Promise.all([
    send(ada, recipe, MISSED, id),
    send(ada, recipe, MISSED, id),
    send(cam, recipe, MISSED),
  ]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 200, 201]);
  const again = await send(ada, recipe, MISSED, id);
  assert.equal(again.status, 200);
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'not_confirmed');

  assert.equal(server.recipe_ai.asked.length, 1);
  const kept = server.database.all('SELECT id FROM mistake_reports');
  assert.equal(kept.length, 1);
  assert.equal((await readRecipe(ada, recipe)).versions.length, 2);
  const other = send(ada, recipe, WRONG, String(kept[0]?.id));
  assert.equal(await refusalOf(other, 409), 'That id belongs to another report.');
});

test('a web page is read again at its own address, and not where it leads by now', async (t) => {
  const { server, ada, recipe } = await startWithImport(t, {}, PAGE_URL);
  rereadAs(server, withLines(FLOUR, EGGS));
  server.page_reader.redirects[PAGE_URL] = 'https://blog.example.com/home';
  const moved = await report(ada, recipe, MISSED);
  assert.equal(moved.outcome, 'not_read');
  assert.deepEqual(server.recipe_ai.asked, []);

  server.page_reader.redirects[PAGE_URL] = `${PAGE_URL}/?utm_source=a`;
  assert.equal((await report(ada, recipe, MISSED)).outcome, 'confirmed');
  assert.deepEqual(
    server.recipe_ai.asked.map(({ kind }) => kind),
    ['text'],
  );
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, EGGS]);
});

test('a recipe with no source, or one taken off the site, has nothing to report', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const typed = await typeRecipe(ada);
  assert.match(await refusalOf(send(ada, typed, MISSED), 409), /did not come from a link/);
  await server.api('POST', '/removal-requests', { body: { address: VIDEO_URL, reason: 'Mine.' } });
  assert.match(await refusalOf(send(ada, recipe, MISSED), 410), /taken off the site/);
  assert.deepEqual(server.recipe_ai.asked, []);
  assert.equal((await readRecipe(ada, recipe)).versions.length, 1);
  assert.deepEqual(server.database.all('SELECT id FROM mistake_reports'), []);
});

test('a recipe from pictures or a recreation has no original to read again', async (t) => {
  const { server, ada } = await startWithImport(t);
  const body = { id: randomUUID(), pictures: [jpeg()], where_from: 'A book' };
  const response = await ada.api('POST', '/recipes/from-pictures', body);
  assert.equal(response.status, 201);
  const recreated = await recreatedRecipe(ada, 'Omelette');
  server.recipe_ai.asked.length = 0;
  const uses = usesIn(server);
  for (const recipe of [body, recreated]) {
    const before = await readRecipe(ada, recipe);
    assert.match(await refusalOf(send(ada, recipe, MISSED), 409), /did not come from a link/);
    assert.deepEqual(await readRecipe(ada, recipe), before);
  }
  assert.deepEqual(server.recipe_ai.asked, []);
  assert.deepEqual(usesIn(server), uses);
  assert.deepEqual(server.database.all('SELECT id FROM mistake_reports'), []);
});

test('a report that does not fit the source is refused and changes nothing', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const listed = { ...MISSED, ingredient_name: 'Flour' };
  assert.match(await refusalOf(send(ada, recipe, listed), 409), /lists that ingredient/);
  const nameless = { ...MISSED, ingredient_name: ' ' };
  assert.match(await refusalOf(send(ada, recipe, nameless), 400), /^mistake\.ingredient_name/);
  assert.deepEqual(server.recipe_ai.asked, []);
  assert.equal((await readRecipe(ada, recipe)).versions.length, 1);
});

test("another household's recipe cannot be reported on, or its copy changed", async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  await report(ada, recipe, MISSED);
  const before = await readRecipe(ada, recipe);
  const eve = addMember(server, 'eve@example.test');
  assert.equal(
    await refusalOf(send(eve, recipe, WRONG), 404),
    'That recipe is not in your recipe box.',
  );
  assert.deepEqual(await readRecipe(ada, recipe), before);
  assert.equal(server.recipe_ai.asked.length, 1);
});

test("a report's id means nothing in another household", async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const { read } = server.recipe_ai;
  const id = randomUUID();
  server.recipe_ai.read = async () => {
    throw new Error('it answered 500');
  };
  assert.equal((await report(ada, recipe, MISSED, id)).outcome, 'not_read');
  server.recipe_ai.read = read;
  const eve = addMember(server, 'eve@example.test');
  const eves = await importLink(eve);

  assert.equal((await report(eve, eves, WRONG, id)).outcome, 'not_confirmed');

  const outcomeIn = (household_id: string) =>
    server.database.get(
      'SELECT outcome FROM mistake_reports WHERE id = ? AND household_id = ?',
      ...[id, household_id],
    )?.outcome;
  assert.equal(outcomeIn(ada.household_id), 'not_read');
  assert.equal(outcomeIn(eve.household_id), 'not_confirmed');
});

test('a member who leaves while the AI works is not shown the recipe', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const cam = addMember(server, 'cam@example.test', ada.household_id);
  rereadAs(server, withLines(FLOUR, EGGS));
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    assert.equal((await cam.api('POST', '/household/leave')).status, 200);
    return read();
  };
  assert.match(await refusalOf(send(cam, recipe, MISSED), 409), /You left the household/);
  // The original bore it out all the same, and the shared recipe is no household's.
  assert.deepEqual(await sharedLines(server, recipe), [FLOUR, SALT, EGGS]);
});

test('a recipe deleted while the AI works takes its report along', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    await ada.api('DELETE', `/recipes/${recipe.id}`);
    return read();
  };
  assert.match(await refusalOf(send(ada, recipe, MISSED), 404), /not in your recipe box/);
  assert.deepEqual(server.database.all('SELECT id FROM mistake_reports'), []);
});

test('reports are limited for each address', async (t) => {
  const { ada } = await startWithImport(t);
  const typed = await typeRecipe(ada);
  const { max_attempts } = ATTEMPT_LIMITS.mistake_report;
  assert.equal(max_attempts, 30);
  for (let sent = 0; sent < max_attempts; sent += 1) {
    assert.equal((await send(ada, typed, MISSED)).status, 409);
  }
  assert.match(await refusalOf(send(ada, typed, MISSED), 429), /Too many attempts/);
});

test('two mistakes put right at the same time are both put right', async (t) => {
  const { server, ada, recipe } = await startWithImport(t);
  const bob = addMember(server, 'bob@example.test');
  const bobs = await importLink(bob);
  rereadAs(server, withLines(line('300 g', 'flour'), EGGS));
  slowDown(server.recipe_ai);
  const reported = await Promise.all([report(ada, recipe, MISSED), report(bob, bobs, WRONG)]);
  assert.deepEqual(
    reported.map(({ outcome }) => outcome),
    ['confirmed', 'confirmed'],
  );
  assert.equal(server.recipe_ai.asked.length, 2);
  assert.deepEqual(await sharedLines(server, recipe), [line('300 g', 'flour'), SALT, EGGS]);
});
