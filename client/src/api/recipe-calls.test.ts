import assert from 'node:assert/strict';
import { test } from 'node:test';

import { noContent, recordedServer, refusal } from '../testing/index.ts';
import { createApi } from './request.ts';

function apiAnswering(...replies: Response[]) {
  const { requests, send } = recordedServer(...replies);
  const session = { getToken: () => 'token-1', end: async () => undefined };
  return { requests, api: createApi({ base_url: '', session, send }) };
}

test('an id from an address and a cursor cannot change which route is asked', async () => {
  const no_page = Response.json({ versions: [], next_cursor: null });
  const { api, requests } = apiAnswering(refusal(404, 'No.'), no_page);
  await assert.rejects(api.getRecipe('../account'), { status: 404 });
  await api.listVersions('a/b', 'c&d=e');
  assert.deepEqual(
    requests.map(({ url }) => url),
    ['/api/recipes/..%2Faccount', '/api/recipes/a%2Fb/versions?cursor=c%26d%3De'],
  );
});

test('a public recipe and a removal request go without the token', async () => {
  const { api, requests } = apiAnswering(refusal(404, 'No.'), refusal(404, 'No.'), noContent());
  await assert.rejects(api.getSource('source-1'));
  await assert.rejects(api.getRecreation('../account'));
  await api.requestRemoval({ address: 'https://example.test/r/1', reason: 'Mine.' });
  assert.deepEqual(
    requests.map(({ token }) => token),
    [null, null, null],
  );
  assert.equal(requests[1]?.url, '/api/recreations/..%2Faccount');
});

test('a reply of another shape is an error, not a recipe', async () => {
  const { api } = apiAnswering(Response.json({ id: 'recipe-1' }));
  await assert.rejects(api.getRecipe('recipe-1'));
});
