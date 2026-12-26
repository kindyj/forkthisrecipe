import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';

import type { Page, ReadOutcome } from '../ports/index.ts';
import { addMember, type TestMember } from './members.ts';
import { PANCAKES, SPEND } from './recipe-ports.ts';
import { startTestServer } from './test-server.ts';

export const POST_URL = 'https://www.instagram.com/p/AbC-12_xYz9';
export const SHARE_URL = 'https://www.instagram.com/share/reel/BaC_d-1';
export const VIDEO_URL = 'https://scontent-abc1-1.cdninstagram.com/reel.mp4';
export const CAPTION = 'Pancakes! 200 g flour, 2 eggs. 1. Mix. 2. Fry.';
export const RECIPE: ReadOutcome = { kind: 'recipe', content: PANCAKES, spend: SPEND };
export const NO_RECIPE: ReadOutcome = { kind: 'not_a_recipe', spend: SPEND };

/** A server whose AI gives these answers in turn, or fails with them. */
export async function startWithPost(
  t: TestContext,
  answers: (ReadOutcome | Error)[] = [RECIPE],
  page: Partial<Page> = {},
) {
  const server = await startTestServer();
  t.after(server.stop);
  server.page_reader.page = {
    text: CAPTION,
    title: null,
    author_name: 'Cook Example',
    author_url: 'https://www.instagram.com/cook.example',
    video: { url: VIDEO_URL, duration_secs: 61.25 },
    ...page,
  };
  server.page_reader.redirects[SHARE_URL] =
    'https://www.instagram.com/cook.example/reel/AbC-12_xYz9/?igsh=abc';
  const left = [...answers];
  server.recipe_ai.read = async () => {
    const answer = left.shift() ?? assert.fail('asked too often');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const uses = () =>
    server.database
      .all('SELECT kind, input_tokens, output_tokens, model_id FROM ai_uses')
      // A row has no prototype, which a plain object is not equal to.
      .map((row) => ({ ...row }));
  const asked = () => server.recipe_ai.asked.map(({ kind }) => kind);
  return { server, uses, asked, ada: addMember(server, 'ada@example.test') };
}

export const send = (member: TestMember, url = POST_URL) =>
  member.api('POST', '/recipes/import', { id: randomUUID(), url });

export const spent = (times: number) => [
  {
    kind: 'link',
    input_tokens: 1200 * times,
    output_tokens: 80 * times,
    model_id: 'stand-in-model',
  },
];
