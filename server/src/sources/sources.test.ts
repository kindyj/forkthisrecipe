import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { sourceSchema } from '@forkthisrecipe/shared';

import { ATTEMPT_LIMITS } from '../auth/index.ts';
import { PageError } from '../ports/index.ts';
import { addMember, type TestMember } from '../testing/members.ts';
import { PANCAKES, slowDown, SPEND } from '../testing/recipe-ports.ts';
import { importLink, PAGE_URL, readRecipe, refusalOf, VIDEO_URL } from '../testing/recipes.ts';
import { startTestServer, TEST_LIMITS, TEST_PUBLIC_URL } from '../testing/test-server.ts';

async function start(t: TestContext) {
  const server = await startTestServer();
  t.after(server.stop);
  const [ada, eve] = [addMember(server, 'ada@example.test'), addMember(server, 'eve@example.test')];
  return { server, ada, eve };
}

const send = (member: TestMember, url: string) =>
  member.api('POST', '/recipes/import', { id: randomUUID(), url });

const usesIn = ({ server }: Awaited<ReturnType<typeof start>>) =>
  server.database.all('SELECT id FROM ai_uses').length;

test('a video becomes a source with its credit, and version 1 of a recipe', async (t) => {
  const { server, ada } = await start(t);
  const id = randomUUID();
  const url = 'https://youtu.be/abcdefghijk?si=share';

  const response = await ada.api('POST', '/recipes/import', { id, url });

  assert.equal(response.status, 201);
  const recipe = await readRecipe(ada, { id });
  assert.deepEqual(recipe.source, {
    source_id: recipe.source?.source_id,
    kind: 'youtube',
    url: VIDEO_URL,
    title: 'Pancakes in five minutes',
    creator_name: 'Video Cook',
    creator_url: 'https://www.youtube.com/@videocook',
    is_hidden: false,
  });
  assert.deepEqual(recipe.current_version.content, PANCAKES);
  assert.equal(recipe.current_version.made_by, 'import');
  assert.equal(recipe.current_version.version_number, 1);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'video', about: VIDEO_URL }]);
});

test('a page is read as text, and credits its author', async (t) => {
  const { server, ada } = await start(t);
  const { source } = await importLink(ada, `${PAGE_URL}?utm_source=x#top`);
  assert.deepEqual(source, {
    source_id: source?.source_id,
    kind: 'web',
    url: PAGE_URL,
    title: 'The best pancakes',
    creator_name: 'Cook Example',
    creator_url: 'https://blog.example.com/about',
    is_hidden: false,
  });
  const { text } = server.page_reader.page;
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'text', about: text }]);
});

test('without facts about the video the credit is its link, and the import works', async (t) => {
  const { server, ada } = await start(t);
  server.video_facts.readFacts = async () => {
    throw new Error('YouTube did not say');
  };
  const { source } = await importLink(ada);
  assert.deepEqual(
    [source?.url, source?.title, source?.creator_name, source?.creator_url],
    [VIDEO_URL, PANCAKES.title, null, null],
  );
  assert.match(String(server.logged_errors), /YouTube did not say/);
});

test('a link somebody imported is free for everybody after', async (t) => {
  const started = await start(t);
  const { server, ada, eve } = started;
  const first = await importLink(ada);

  const second = await importLink(eve, 'https://m.youtube.com/watch?v=abcdefghijk');

  assert.equal(second.source?.source_id, first.source?.source_id);
  assert.deepEqual(second.current_version.content, first.current_version.content);
  assert.notEqual(second.id, first.id);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(started), 1);
});

test('a link sent by two people at once is read once', async (t) => {
  const started = await start(t);
  const { server, ada, eve } = started;
  slowDown(server.recipe_ai);
  const recipes = await Promise.all([importLink(ada), importLink(eve)]);
  assert.equal(recipes[0].source?.source_id, recipes[1].source?.source_id);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(started), 1);
});

test('a link the household has already gives the recipe it has', async (t) => {
  const { server, ada } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const recipe = await importLink(ada);
  await ada.api('POST', '/removal-requests', { address: VIDEO_URL, reason: 'Mine.' });

  const again = await send(bob, VIDEO_URL);

  assert.equal(again.status, 200);
  assert.equal(((await again.json()) as { id: string }).id, recipe.id);
  assert.equal(server.database.all('SELECT id FROM recipes').length, 1);
});

for (const [url, message] of [
  ['https://www.tiktok.com/@cook/video/1', /only YouTube and web pages/],
  ['https://www.instagram.com/reel/a/', /only YouTube and web pages/],
  ['https://music.youtube.com/watch?v=abcdefghijk', /does not lead to one video/],
  ['http://blog.example.com/', /starting with https/],
] as const) {
  test(`${url} is refused before anything is asked`, async (t) => {
    const started = await start(t);
    assert.match(await refusalOf(send(started.ada, url), 400), message);
    assert.deepEqual([started.server.recipe_ai.asked.length, usesIn(started)], [0, 0]);
  });
}

test('a page that cannot be read costs nothing, and the answer does not say why', async (t) => {
  const started = await start(t);
  started.server.page_reader.readPage = async () => {
    throw new PageError('it is not on the public internet');
  };
  const error = await refusalOf(send(started.ada, PAGE_URL), 422);
  assert.match(error, /^That page could not be read/);
  assert.ok(!error.includes('internet'));
  assert.deepEqual([started.server.recipe_ai.asked.length, usesIn(started)], [0, 0]);
});

test('a link that holds no recipe keeps nothing but the use, and can be sent again', async (t) => {
  const started = await start(t);
  const { server, ada } = started;
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => ({ kind: 'not_a_recipe', spend: SPEND });
  assert.match(await refusalOf(send(ada, VIDEO_URL), 422), /No recipe was found/);
  assert.deepEqual(server.database.all('SELECT id FROM sources'), []);
  assert.equal(usesIn(started), 1);

  server.recipe_ai.read = read;
  assert.equal((await send(ada, VIDEO_URL)).status, 201);
});

test('a member who leaves the household meanwhile adds nothing to it', async (t) => {
  const { server, ada } = await start(t);
  const bob = addMember(server, 'bob@example.test', ada.household_id);
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    assert.equal((await bob.api('POST', '/household/leave')).status, 200);
    return read();
  };
  assert.match(await refusalOf(send(bob, VIDEO_URL), 409), /You left the household/);
  assert.deepEqual(server.database.all('SELECT id FROM recipes'), []);
  // It was paid for, so the next to ask gets it.
  assert.equal(server.database.all('SELECT id FROM sources').length, 1);
});

test('an account deleted while its link is read still leaves the source', async (t) => {
  const { server, ada } = await start(t);
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    await ada.api('DELETE', '/account');
    return read();
  };
  await refusalOf(send(ada, VIDEO_URL), 409);
  const [source] = server.database.all('SELECT imported_by_member_id AS member FROM sources');
  assert.equal(source?.member, null);
});

test('anybody can read a source, which says nothing of who saved it', async (t) => {
  const { server, ada } = await start(t);
  const { source } = await importLink(ada);
  const path = `/sources/${source?.source_id}`;

  const response = await server.api('GET', path);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const text = await response.text();
  for (const secret of [ada.id, ada.email, ada.household_id]) assert.ok(!text.includes(secret));
  assert.deepEqual(sourceSchema.strict().parse(JSON.parse(text)), {
    ...source,
    content: PANCAKES,
    created_at_ms: server.clock.now().getTime(),
  });
});

test('there is no source by an unknown id, nor by a recipe or version id', async (t) => {
  const { server, ada } = await start(t);
  const recipe = await importLink(ada);
  for (const id of [randomUUID(), 'x', recipe.id, recipe.current_version.id]) {
    assert.equal(
      await refusalOf(server.api('GET', `/sources/${id}`), 404),
      'There is no such recipe.',
    );
  }
});

for (const [name, addressOf] of [
  ['the original link', () => 'https://youtu.be/abcdefghijk'],
  ['the public page', (source_id: string) => `${TEST_PUBLIC_URL}/r/${source_id}?from=x`],
] as const) {
  test(`anybody can have a source hidden by ${name}, and copies stay`, async (t) => {
    const { server, ada, eve } = await start(t);
    const recipe = await importLink(ada);
    const source_id = recipe.source?.source_id ?? assert.fail();
    const body = {
      address: addressOf(source_id),
      reason: 'It is mine.',
      contact_email: 'Cook@Example.com',
    };

    assert.equal((await server.api('POST', '/removal-requests', { body })).status, 204);

    await refusalOf(server.api('GET', `/sources/${source_id}`), 404);
    assert.match(await refusalOf(send(eve, VIDEO_URL), 410), /taken off the site/);
    const kept = await readRecipe(ada, recipe);
    assert.deepEqual(kept.current_version, recipe.current_version);
    assert.equal(kept.source?.is_hidden, true);
    const [request] = server.database.all(
      'SELECT source_id, reason, contact_email, requested_at_ms FROM removal_requests',
    );
    assert.deepEqual(
      { ...request },
      {
        source_id,
        reason: 'It is mine.',
        contact_email: 'cook@example.com',
        requested_at_ms: server.clock.now().getTime(),
      },
    );
  });
}

test('a removal request for what the site does not have is a 404', async (t) => {
  const { server } = await start(t);
  for (const address of [VIDEO_URL, 'https://www.tiktok.com/x', 'nonsense']) {
    const body = { address, reason: 'Mine.' };
    const answer = server.api('POST', '/removal-requests', { body });
    assert.match(await refusalOf(answer, 404), /No recipe on this site/);
  }
});

test('reading, importing and asking for removal each have a limit for one address', async (t) => {
  const { server, ada } = await start(t);
  const body = { address: VIDEO_URL, reason: 'Mine.' };
  const attempts: [keyof typeof ATTEMPT_LIMITS, () => Promise<Response>][] = [
    ['source', () => server.api('GET', '/sources/x')],
    ['recipe_import', () => send(ada, VIDEO_URL)],
    ['removal_request', () => server.api('POST', '/removal-requests', { body })],
  ];
  for (const [kind, attempt] of attempts) {
    for (let made = 0; made < ATTEMPT_LIMITS[kind].max_attempts; made += 1) {
      assert.notEqual((await attempt()).status, 429);
    }
    assert.match(await refusalOf(attempt(), 429), /Too many attempts/);
  }
});

const hide = async (member: TestMember, address: string) => {
  const body = { address, reason: 'Mine.' };
  assert.equal((await member.api('POST', '/removal-requests', body)).status, 204);
};

for (const [name, address] of [
  ['with a query', `${PAGE_URL}?a=1`],
  ['with a slash at its end', `${PAGE_URL}/`],
  ['with both', `${PAGE_URL}/?a=1`],
] as const) {
  test(`the address of a hidden page ${name} is refused like the page itself`, async (t) => {
    const { server, ada, eve } = await start(t);
    await importLink(ada, PAGE_URL);
    await hide(ada, PAGE_URL);
    assert.match(await refusalOf(send(eve, address), 410), /taken off the site/);
    assert.equal(server.recipe_ai.asked.length, 1);
  });
}

test('a page hidden under an address with a query is refused without it', async (t) => {
  const { ada, eve } = await start(t);
  await importLink(ada, `${PAGE_URL}?a=1`);
  await hide(ada, `${PAGE_URL}?a=1`);
  assert.match(await refusalOf(send(eve, PAGE_URL), 410), /taken off the site/);
});

test('hiding a page leaves other pages of the site alone', async (t) => {
  const { ada, eve } = await start(t);
  await importLink(ada, PAGE_URL);
  await importLink(ada, 'https://blog.example.com/?p=1');
  await hide(ada, PAGE_URL);
  await hide(ada, 'https://blog.example.com/?p=1');
  for (const address of [`${PAGE_URL}-2`, `${PAGE_URL}/thin`, 'https://blog.example.com/?p=2']) {
    assert.equal((await send(eve, address)).status, 201, address);
  }
  assert.match(await refusalOf(send(eve, 'https://blog.example.com/?p=1'), 410), /taken off/);
});

const SHORT_URL = 'https://short.example.com/x';

test('a source is kept under the address its link leads to, and read once for both', async (t) => {
  const started = await start(t);
  const { server, ada, eve } = started;
  server.page_reader.redirects[SHORT_URL] = `${PAGE_URL}/?utm_source=x`;

  const first = await importLink(ada, SHORT_URL);
  const second = await importLink(eve, PAGE_URL);
  const third = await importLink(eve, SHORT_URL);

  assert.equal(first.source?.url, PAGE_URL);
  assert.equal(second.source?.source_id, first.source?.source_id);
  assert.equal(third.id, second.id);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(started), 1);
});

test('two links that lead to one page, sent at once, are read once', async (t) => {
  const started = await start(t);
  const { server, ada, eve } = started;
  server.page_reader.redirects[SHORT_URL] = PAGE_URL;
  slowDown(server.recipe_ai);
  const recipes = await Promise.all([importLink(ada, SHORT_URL), importLink(eve, PAGE_URL)]);
  assert.equal(recipes[0].source?.source_id, recipes[1].source?.source_id);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(started), 1);
});

test('a link that leads to a hidden page is refused, and costs nothing', async (t) => {
  const started = await start(t);
  const { server, ada, eve } = started;
  await importLink(ada, PAGE_URL);
  await hide(ada, PAGE_URL);
  server.page_reader.redirects[SHORT_URL] = `${PAGE_URL}?a=1`;
  assert.match(await refusalOf(send(eve, SHORT_URL), 410), /taken off the site/);
  assert.equal(server.recipe_ai.asked.length, 1);
  assert.equal(usesIn(started), 1);
});

test('a link that leads to a video is read as that video', async (t) => {
  const started = await start(t);
  const { server, ada } = started;
  server.page_reader.redirects[SHORT_URL] = 'https://m.youtube.com/watch?v=abcdefghijk&t=3';
  const { source } = await importLink(ada, SHORT_URL);
  assert.deepEqual([source?.kind, source?.url], ['youtube', VIDEO_URL]);
  assert.deepEqual(server.recipe_ai.asked, [{ kind: 'video', about: VIDEO_URL }]);
  assert.equal(usesIn(started), 1);
});

test('a link that leads to a site that does not work yet says so, and costs nothing', async (t) => {
  const started = await start(t);
  started.server.page_reader.redirects[SHORT_URL] = 'https://www.tiktok.com/@cook/video/1';
  assert.match(await refusalOf(send(started.ada, SHORT_URL), 400), /only YouTube and web pages/);
  assert.deepEqual([started.server.recipe_ai.asked.length, usesIn(started)], [0, 0]);
});

test('a page hidden while it is read is not kept again', async (t) => {
  const { server, ada, eve } = await start(t);
  await importLink(ada, `${PAGE_URL}?a=1`);
  const { read } = server.recipe_ai;
  server.recipe_ai.read = async () => {
    await hide(ada, `${PAGE_URL}?a=1`);
    return read();
  };
  assert.match(await refusalOf(send(eve, PAGE_URL), 410), /taken off the site/);
  assert.equal(server.database.all('SELECT id FROM sources').length, 1);
});

test('a member with uses left is not refused for one who has none', async (t) => {
  const allowance_limits = { ...TEST_LIMITS, free_uses_per_month: 0 };
  const server = await startTestServer({}, { allowance_limits });
  t.after(server.stop);
  const [ada, bob] = [addMember(server, 'ada@example.test'), addMember(server, 'bob@example.test')];
  server.database.run('INSERT INTO beta_testers VALUES (?, 1)', bob.email);
  // Both have the page at the same moment.
  const { readPage } = server.page_reader;
  const both = Promise.withResolvers<void>();
  let readers = 0;
  server.page_reader.readPage = async (url) => {
    readers += 1;
    if (readers === 2) both.resolve();
    await both.promise;
    return readPage(url);
  };
  const answers = await Promise.all([send(ada, PAGE_URL), send(bob, PAGE_URL)]);
  assert.deepEqual(
    answers.map(({ status }) => status),
    [429, 201],
  );
});
