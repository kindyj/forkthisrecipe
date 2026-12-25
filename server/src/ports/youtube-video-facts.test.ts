import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SendRequest } from './send-request.ts';
import { youtubeVideoFacts } from './youtube-video-facts.ts';

const VIDEO = 'https://www.youtube.com/watch?v=abcdefghijk';

const factsFrom = (sendRequest: SendRequest) => youtubeVideoFacts({ sendRequest }).readFacts(VIDEO);

test('asks for the video by its address and reads whose it is', async () => {
  let asked = '';
  const facts = await factsFrom(async (url) => {
    asked = url;
    return Response.json({
      title: ' Pancakes ',
      author_name: 'Video Cook',
      author_url: 'https://www.youtube.com/@videocook',
      html: '<iframe></iframe>',
    });
  });
  assert.equal(
    asked,
    'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabcdefghijk&format=json',
  );
  assert.deepEqual(facts, {
    title: 'Pancakes',
    creator_name: 'Video Cook',
    creator_url: 'https://www.youtube.com/@videocook',
  });
});

test('leaves out what is missing and an address a link may not point to', async () => {
  const answer = { title: 7, author_name: '', author_url: 'javascript:alert(1)' };
  assert.deepEqual(await factsFrom(async () => Response.json(answer)), {
    title: null,
    creator_name: null,
    creator_url: null,
  });
});

const FAILURES: [string, SendRequest, RegExp][] = [
  ['a refusal', async () => new Response('Unauthorized', { status: 401 }), /it answered 401/],
  ['an answer that is not JSON', async () => new Response('<p>'), /could not be read/],
  [
    'no answer in time',
    async () => {
      throw new DOMException('late', 'TimeoutError');
    },
    /could not be reached \(TimeoutError\)/,
  ],
];

for (const [name, answer, message] of FAILURES) {
  test(`${name} is thrown`, () => assert.rejects(factsFrom(answer), { message }));
}
