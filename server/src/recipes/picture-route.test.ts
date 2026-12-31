import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';

import { MAX_PICTURES_BYTES, recipeSchema } from '@forkthisrecipe/shared';
import type { Request } from 'express';

import { addMember, type TestMember } from '../testing/members.ts';
import { jpeg } from '../testing/pictures.ts';
import { SPEND } from '../testing/recipe-ports.ts';
import { refusalOf } from '../testing/recipes.ts';
import { cutLimits } from '../testing/stalling-server.ts';
import { startTestServer, type TestServer } from '../testing/test-server.ts';
import { MAX_CHUNKS, readSentPictures } from './picture-request.ts';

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
    for (let tries = 0; recipe_ai.asked.length < times; tries += 1) {
      assert.ok(tries < 500, `the AI was asked ${recipe_ai.asked.length} times, not ${times}`);
      await wait(5);
    }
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

test('pictures of food that cannot be told say to name the dish', async (t) => {
  const { server, ada } = await start(t);
  server.recipe_ai.look = async () => ({ kind: 'no_recipe', seen: 'food', spend: SPEND });
  assert.equal(
    await refusalOf(send(ada, { may_recreate_dish: true }), 422),
    'Those pictures show food, but it could not be told which dish it is, so nothing was saved. Take one from closer, or name the dish instead.',
  );
});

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

test('pictures have 60 seconds to arrive, and the whole answer less than Cloudflare waits', async (t) => {
  const { ada } = await start(t);
  const startLimit = t.mock.method(AbortSignal, 'timeout');
  assert.equal((await send(ada)).status, 201);
  assert.deepEqual(
    startLimit.mock.calls.map((call) => call.arguments),
    [[115_000], [60_000]],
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

test('the largest request is read when it arrives a kilobyte at a time', async (t) => {
  const { server, ada } = await start(t);
  const pictures = Array(4).fill(jpeg(MAX_PICTURES_BYTES / 4));
  const whole = Buffer.from(JSON.stringify({ id: randomUUID(), pictures }));
  let start_byte = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (start_byte >= whole.length) return controller.close();
      controller.enqueue(whole.subarray(start_byte, start_byte + 1000));
      start_byte += 1000;
    },
  });
  const { status } = await server.request('/api/recipes/from-pictures', {
    ...{ method: 'POST', body, duplex: 'half' },
    headers: { authorization: `Bearer ${ada.token}` },
  });
  assert.equal(status, 201);
  assert.equal(server.recipe_ai.asked[0]?.about, pictures.join(' '));
});

// Each piece takes a turn of the event loop, and on a busy machine those are slow. Without the limit
// on pieces nothing ends the connection, and the test fails when its time is up.
test(
  'a request is read up to a number of pieces, and the connection ends there',
  { timeout: 60_000 },
  async (t) => {
    const { server, ada } = await start(t);
    const path = '/api/recipes/from-pictures';
    const answer = await server.postInBytes(path, ada.token);
    // The connection may end before the answer has arrived.
    if (answer) assert.match(answer, /^HTTP\/1\.1 400 [^]*Connection: close/);
    assert.equal((await send(ada)).status, 201);
  },
);

test('what comes after the last piece that is read is not taken', async () => {
  const body = new PassThrough();
  const request = Object.assign(body, { get: () => undefined }) as unknown as Request;
  const reading = assert.rejects(readSentPictures(request), {
    status: 400,
    message: 'The pictures did not arrive.',
  });
  for (let sent = 0; sent <= MAX_CHUNKS; sent += 1) body.write('A');
  await reading;
  assert.equal(body.isPaused(), true);
});
