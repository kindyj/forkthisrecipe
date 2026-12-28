import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';

import { recipeSchema } from '@forkthisrecipe/shared';
import type { Request } from 'express';

import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { cutLimits } from '../testing/stalling-server.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';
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

const BUSY = 'Too many pictures are being read just now. Try again in a minute.';
const OTHER_WAYS = 'You can paste the recipe as text or type it in instead.';

/** An AI that answers nothing until it is let go, and what waits until it was asked so often. */
function holdAi({ recipe_ai }: TestServer) {
  const { look } = recipe_ai;
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  recipe_ai.look = async () => {
    await held;
    return look();
  };
  const untilAsked = async (times: number) => {
    while (recipe_ai.asked.length < times) await wait(5);
  };
  return { letGo, untilAsked };
}

// Without a place taken, what the test expects to be refused would wait for the AI for ever.
const limit = { timeout: 20_000 };
test(
  'a request keeps its place until the AI has answered, for its member and the site',
  limit,
  async (t) => {
    const { server, ada } = await start(t);
    const [bob, eve] = [
      addMember(server, 'bob@example.test'),
      addMember(server, 'eve@example.test'),
    ];
    const { letGo, untilAsked } = holdAi(server);
    t.after(letGo);

    const held = [send(ada), send(ada)];
    await untilAsked(2);
    const refused = await send(ada);
    assert.equal(refused.headers.get('retry-after'), '60');
    assert.equal(await refusalOf(Promise.resolve(refused), 503), BUSY);

    held.push(send(bob));
    await untilAsked(3);
    assert.equal(await refusalOf(send(eve), 503), BUSY);
    assert.equal(server.recipe_ai.asked.length, 3);

    letGo();
    assert.deepEqual(
      (await Promise.all(held)).map(({ status }) => status),
      [201, 201, 201],
    );
    assert.equal((await send(eve)).status, 201);
  },
);

test('without a word on where it is from, a recipe from pictures still can have no public page', async (t) => {
  const { server, ada } = await start(t);
  await ada.api('POST', '/recipes/import', { id: randomUUID(), url: 'https://example.com/a' });
  const [source] = server.database.all('SELECT id FROM sources');
  for (const fields of [{}, { where_from: ' ' }]) {
    const { id } = recipeSchema.parse(await (await send(ada, fields)).json());
    const row = server.database.get('SELECT is_from_pictures FROM recipes WHERE id = ?', id);
    assert.equal(row?.is_from_pictures, 1);
    assert.throws(
      () =>
        server.database.run(
          'UPDATE recipes SET source_id = ? WHERE id = ?',
          String(source?.id),
          id,
        ),
      /CHECK/,
    );
  }
});

for (const [seen, words] of [
  ['food', 'Those pictures show food, but no written recipe.'],
  ['not_food', 'No recipe was found in those pictures.'],
  [
    'unreadable',
    'Those pictures could not be read. Take them again from closer or in better light.',
  ],
] as const) {
  test(`pictures that show "${seen}" are answered with the other ways to add a recipe`, async (t) => {
    const { server, ada } = await start(t);
    server.recipe_ai.look = async () => ({ kind: 'no_recipe', seen, spend: SPEND });
    assert.equal(await refusalOf(send(ada), 422), `${words} ${OTHER_WAYS}`);
  });
}

const COUNT_WORDS = 'A recipe can be read from 1 to 4 pictures.';
const NOT_PICTURES = 'That request does not hold pictures as they are sent here.';
for (const [name, fields, words] of [
  ['no picture', { pictures: [] }, COUNT_WORDS],
  ['five pictures', { pictures: Array(5).fill(jpeg()) }, COUNT_WORDS],
  ['a picture that is not Base64', { pictures: ['not base64!'] }, NOT_PICTURES],
  ['pictures that are no list', { pictures: 'AAAA' }, NOT_PICTURES],
  ['no id', { id: undefined }, NOT_PICTURES],
  [
    'a long note',
    { where_from: 'a'.repeat(201) },
    'Where it is from can have 200 characters at most.',
  ],
] as const) {
  test(`${name}: refused in words for the member`, async (t) => {
    const { ada } = await start(t);
    assert.equal(await refusalOf(send(ada, fields), 400), words);
  });
}

test('a picture is a JPEG by its first three bytes', async (t) => {
  const { ada } = await start(t);
  for (const [bytes, status] of [
    ['ffd8ffe0', 201],
    ['ffd800e0', 415],
    ['ffd8', 415],
  ] as const) {
    const picture = Buffer.from(bytes, 'hex').toString('base64');
    assert.equal((await send(ada, { pictures: [picture] })).status, status, bytes);
  }
});

test('pictures have 60 seconds to arrive', async (t) => {
  const { ada } = await start(t);
  const startLimit = t.mock.method(AbortSignal, 'timeout');
  assert.equal((await send(ada)).status, 201);
  assert.deepEqual(
    startLimit.mock.calls.map((call) => call.arguments),
    [[60_000]],
  );
});

test('a member whose pictures come too late is told so', async (t) => {
  const { server, ada } = await start(t);
  cutLimits(t);
  const endless = new ReadableStream({
    start: (controller) => controller.enqueue(new TextEncoder().encode('{"pictures":["')),
  });
  const answer = server.request('/api/recipes/from-pictures', {
    ...{ method: 'POST', body: endless, duplex: 'half' },
    headers: { authorization: `Bearer ${ada.token}` },
  });
  assert.equal(
    await refusalOf(answer, 400),
    'The pictures took too long to arrive. Try again on a better connection.',
  );
});

test('what still comes after a refusal is let go of, also when nothing of it was read', async () => {
  const body = new PassThrough();
  const request = Object.assign(body, { get: () => '99999999' }) as unknown as Request;
  await assert.rejects(readSentPictures(request), /too large together/);
  assert.equal(body.readableFlowing, true);
});
