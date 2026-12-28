import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';

import {
  aiAllowanceSchema,
  MAX_PICTURE_BYTES,
  MAX_PICTURES_BYTES,
  MAX_WHERE_FROM_LENGTH,
  recipeSchema,
} from '@forkthisrecipe/shared';
import type { Request } from 'express';
import { PassThrough } from 'node:stream';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { AiSentError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { PANCAKES, slowDown, SPEND } from '../testing/recipe-ports.ts';
import { readRecipe, refusalOf } from '../testing/recipes.ts';
import { startTestServer, TEST_ADMIN_EMAIL, type TestServer } from '../testing/test-server.ts';
import { MAX_AT_ONCE, MAX_OF_ONE_MEMBER, picturePlaces } from './picture-places.ts';
import { readSentPictures } from './picture-request.ts';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  return { server, ada: addMember(server, 'ada@example.test') };
}

const send = (member: TestMember, fields: object = {}) =>
  member.api('POST', '/recipes/from-pictures', {
    ...{ id: randomUUID(), pictures: [jpeg()] },
    ...fields,
  });

async function usesLeft(member: TestMember) {
  const allowance = await (await member.api('GET', '/ai-allowance')).json();
  return aiAllowanceSchema.parse(allowance).uses_left;
}

const rowsOf = ({ database }: TestServer, table: string) =>
  database.all(`SELECT * FROM ${table}`).map((row) => ({ ...row }));

test('four pictures are read together for one use, and make a recipe of the household', async (t) => {
  const { server, ada } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const pictures = [1, 2, 3, 4].map((fill) => jpeg(300, fill));

  const response = await send(ada, { pictures, where_from: ' My aunt’s book ' });

  assert.equal(response.status, 201);
  const recipe = recipeSchema.parse(await response.json());
  assert.deepEqual(recipe.current_version.content, PANCAKES);
  assert.equal(recipe.current_version.made_by, 'import');
  assert.equal(recipe.where_from, 'My aunt’s book');
  assert.deepEqual(await readRecipe(bob, recipe), recipe);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'pictures', about: pictures.join(' ') }]);
  assert.equal(await usesLeft(ada), 4);
  assert.deepEqual(
    rowsOf(server, 'ai_uses').map(({ kind, input_tokens }) => [kind, input_tokens]),
    [['pictures', SPEND.input_tokens]],
  );
});

test('where it is from can be left out, or be blank', async (t) => {
  const { ada } = await start(t);
  for (const fields of [{}, { where_from: ' ' }, { where_from: null }]) {
    const recipe = recipeSchema.parse(await (await send(ada, fields)).json());
    assert.equal(recipe.where_from, null);
  }
});

test('nothing of a picture is kept or logged, whatever becomes of it', async (t) => {
  const { server, ada } = await start(t);
  const picture = jpeg(3000, 7);
  const [start_of_it, middle] = [picture.slice(0, 24), picture.slice(2000, 2024)];
  const { look } = server.recipe_ai;
  const failing = async () => {
    throw new AiSentError('its answer could not be read', SPEND);
  };
  const unmade = async () => ({ kind: 'no_recipe' as const, seen: 'food' as const, spend: SPEND });

  for (const [next, status] of [
    [look, 201],
    [failing, 503],
    [unmade, 422],
  ] as const) {
    server.recipe_ai.look = next;
    assert.equal((await send(ada, { pictures: [picture] })).status, status);
  }

  const tables = server.database.all("SELECT name FROM sqlite_schema WHERE type = 'table'");
  const everything =
    JSON.stringify(tables.map(({ name }) => rowsOf(server, String(name)))) +
    inspect(server.logged_errors, { depth: null, showHidden: true });
  assert.ok(everything.includes('could not be read'));
  for (const part of [start_of_it, middle]) assert.ok(!everything.includes(part));
});

test('a recipe from pictures makes no public page, and stays in its household', async (t) => {
  const { server, ada } = await start(t);
  const eve = addMember(server, 'eve@example.test');
  const same = { id: randomUUID(), pictures: [jpeg()], where_from: 'A cookbook' };
  const recipe = recipeSchema.parse(await (await send(ada, same)).json());

  assert.equal(recipe.source, null);
  assert.deepEqual(rowsOf(server, 'sources'), []);
  assert.equal((await server.api('GET', `/sources/${recipe.id}`)).status, 404);

  // The same pictures of another household are read anew, for a use of its own.
  const { where_from, ...others } = same;
  assert.equal(where_from, 'A cookbook');
  const eves = await send(eve, others);
  assert.equal(eves.status, 201);
  assert.equal(recipeSchema.parse(await eves.json()).where_from, null);
  assert.equal(server.recipe_ai.asked.length, 2);
  assert.equal(await usesLeft(eve), 4);

  // The database itself refuses to give it a source, which is what has a public page.
  await ada.api('POST', '/recipes/import', { id: randomUUID(), url: 'https://example.com/a' });
  const [source] = rowsOf(server, 'sources');
  assert.throws(
    () =>
      server.database.run(
        'UPDATE recipes SET source_id = ? WHERE id = ?',
        String(source?.id),
        same.id,
      ),
    /CHECK/,
  );
});

for (const [seen, words] of [
  ['food', /show food, but it could not be told which dish it is, .*name the dish/],
  ['not_food', /^No recipe was found in those pictures\./],
  ['unreadable', /could not be read\. Take them again/],
] as const) {
  test(`pictures that show "${seen}" add nothing and count, as a page with no recipe does`, async (t) => {
    const { server, ada } = await start(t);
    server.recipe_ai.look = async () => ({ kind: 'no_recipe', seen, spend: SPEND });

    assert.match(await refusalOf(send(ada), 422), words);

    assert.deepEqual(rowsOf(server, 'recipes'), []);
    assert.equal(await usesLeft(ada), 4);
  });
}

test('sent twice, even at once, pictures are read once', async (t) => {
  const { server, ada } = await start(t);
  slowDown(server.recipe_ai);
  const sent = { id: randomUUID() };

  const answers = await Promise.all([send(ada, sent), send(ada, sent)]);

  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 201]);
  assert.equal((await send(ada, sent)).status, 200);
  assert.equal(server.recipe_ai.asked.length, 1);
});

const largest = MAX_PICTURE_BYTES;
const REFUSED: [name: string, fields: object, status: number, words: RegExp][] = [
  ['no picture', { pictures: [] }, 400, /1 to 4 pictures/],
  ['five pictures', { pictures: Array(5).fill(jpeg()) }, 400, /1 to 4 pictures/],
  ['a picture over the limit', { pictures: [jpeg(largest + 1)] }, 413, /can have 5 MB/],
  [
    'pictures over the limit together',
    { pictures: [jpeg(largest), jpeg(largest), jpeg(MAX_PICTURES_BYTES - 2 * largest + 1)] },
    413,
    /too large together/,
  ],
  ['far too much', { pictures: Array(4).fill(jpeg(largest)) }, 413, /too large together/],
  [
    'a PNG among them',
    { pictures: [jpeg(), Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')] },
    ...([415, /not a JPEG/] as const),
  ],
  ['text', { pictures: ['not base64!'] }, 400, /does not hold pictures/],
  ['a long note', { where_from: 'a'.repeat(201) }, 400, /can have 200 characters/],
];

for (const [name, fields, status, words] of REFUSED) {
  test(`${name} is refused before the AI is asked, and costs nothing`, async (t) => {
    const { server, ada } = await start(t);
    assert.match(await refusalOf(send(ada, fields), status), words);
    assert.deepEqual([server.recipe_ai.asked, rowsOf(server, 'ai_uses')], [[], []]);
  });
}

test('as much as is allowed is read', async (t) => {
  const { ada } = await start(t);
  const rest = MAX_PICTURES_BYTES - 2 * largest;
  const response = await send(ada, { pictures: [jpeg(largest), jpeg(largest), jpeg(rest)] });
  assert.equal(response.status, 201);
});

test('without a session nothing is waited for: the answer comes before the pictures', async (t) => {
  const { server } = await start(t);
  const endless = new ReadableStream({
    start: (controller) => controller.enqueue(new TextEncoder().encode('{"pictures":["')),
  });
  const { status } = await server.request('/api/recipes/from-pictures', {
    ...{ method: 'POST', body: endless, duplex: 'half' },
  });
  assert.equal(status, 401);
});

test('pictures count among the imports of an address', async (t) => {
  const { server, ada } = await start(t);
  const { max_attempts } = ATTEMPT_LIMITS.recipe_import;
  for (let sent = 0; sent < max_attempts; sent += 1) await send(ada, { pictures: [] });
  assert.match(await refusalOf(send(ada), 429), /^Too many attempts/);
  assert.equal(server.recipe_ai.asked.length, 0);
});

/** A request whose body a test writes, or never ends. */
function openRequest(content_length = '0') {
  const body = new PassThrough();
  const request = Object.assign(body, { get: () => content_length }) as unknown as Request;
  return { body, request };
}

test('pictures that do not arrive in time are refused, and what still comes is let go', async (t) => {
  // The time limit alone does not keep Node running.
  const waiting = setInterval(() => {}, 1000);
  t.after(() => clearInterval(waiting));
  const { body, request } = openRequest();
  body.write('{');
  await assert.rejects(readSentPictures(request, 20), /took too long to arrive/);
  assert.equal(body.readableFlowing, true);
  assert.equal(body.listenerCount('data'), 0);
});

test('a sender who goes away is not waited for', async () => {
  const { body, request } = openRequest();
  const reading = readSentPictures(request);
  body.destroy();
  await assert.rejects(reading, /did not arrive/);
});

test('a body that says it is too large is refused before it comes', async () => {
  const { request } = openRequest(String(2 * MAX_PICTURES_BYTES));
  await assert.rejects(readSentPictures(request), /too large together/);
});

test('one that is too large without saying so is refused as it comes', async () => {
  const { body, request } = openRequest();
  const reading = readSentPictures(request);
  const chunk = Buffer.alloc(1_000_000, 'a');
  const sending = setInterval(() => body.write(chunk));
  await assert.rejects(reading, /too large together/);
  clearInterval(sending);
});

for (const [name, start] of [
  ['lists in lists', '['.repeat(300)],
  ['many empty objects', `[${'{},'.repeat(300)}`],
  ['many empty lists', `[${'[],'.repeat(300)}`],
  ['many numbers', `[${'1,'.repeat(300)}`],
  ['many fields', `{${'"a":1'.repeat(300)}`],
] as const) {
  test(`${name} are refused as they come, before the rest is waited for`, async (t) => {
    const { body, request } = openRequest();
    t.after(() => body.destroy());
    body.write(start);
    // Its own time limit would be the other way out, with other words.
    const waiting = setInterval(() => {}, 1000);
    t.after(() => clearInterval(waiting));
    await assert.rejects(readSentPictures(request, 1000), {
      status: 400,
      message: 'That request does not hold pictures as they are sent here.',
    });
  });
}

test('the largest request a member can make is read, whatever its note is made of', async (t) => {
  const { server } = await start(t);
  // An admin has uses enough for every mark.
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const pictures = Array(4).fill(jpeg(MAX_PICTURES_BYTES / 4));
  for (const mark of [',', ':', '[', '{', '"', '\\', '\u0001', '字']) {
    const where_from = mark.repeat(MAX_WHERE_FROM_LENGTH);
    const response = await send(admin, {
      pictures: mark === '{' ? pictures : [jpeg()],
      where_from,
    });
    assert.equal(response.status, 201, mark);
    assert.equal(recipeSchema.parse(await response.json()).where_from, where_from);
  }
});

test('the site holds a few requests with pictures at once, and one member not all', () => {
  const takePlace = picturePlaces();
  const busy = { status: 503, retry_after_secs: 60 };
  const own = Array.from({ length: MAX_OF_ONE_MEMBER }, () => takePlace('ada'));
  assert.throws(() => takePlace('ada'), busy);
  for (let taken = own.length; taken < MAX_AT_ONCE; taken += 1) takePlace(`member ${taken}`);
  assert.throws(() => takePlace('eve'), busy);

  own[0]?.();
  own[0]?.();

  takePlace('eve');
  assert.throws(() => takePlace('bob'), busy);
});

test('a place is free again after an answer of any kind', async (t) => {
  const { server, ada } = await start(t);
  for (let sent = 0; sent <= MAX_AT_ONCE; sent += 1) await send(ada, { pictures: [] });
  server.recipe_ai.look = async () => ({ kind: 'no_recipe', seen: 'food', spend: SPEND });
  for (let sent = 0; sent <= MAX_OF_ONE_MEMBER; sent += 1) {
    assert.equal((await send(ada)).status, 422);
  }
});
