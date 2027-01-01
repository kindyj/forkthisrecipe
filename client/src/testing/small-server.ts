import type { Household } from '@forkthisrecipe/shared';

import type { RecordedRequest } from './recorded-server';
import { answerHiddenSources, type SmallRemovalRequests } from './small-hidden-sources';
import { answerHousehold } from './small-household';
import { smallRecipeBox } from './small-recipe-box';

export const MEMBER_ID = '7d3f0c52-6a0e-4a53-9a55-0f6a4a0f7b11';

const HOUSEHOLD: Household = {
  id: '0b9d4f0e-55c1-4c36-8f5e-6a1d5d0a2c22',
  members: [{ id: MEMBER_ID, email: 'ada@example.test', joined_at_ms: 1 }],
  signed_in_member_id: MEMBER_ID,
};

/**
 * Stands in for `fetch` where a screen reads again: it keeps a household and its recipe
 * box, and answers as the server does, without most of its checks.
 */
export function smallServer() {
  const requests: RecordedRequest[] = [];
  const server = {
    requests,
    household: structuredClone(HOUSEHOLD),
    box: smallRecipeBox(),
    removal_requests: new Map() as SmallRemovalRequests,
    /** While set, every request fails with it: an error for no answer, or a response. */
    failure: undefined as (() => Response | Error) | undefined,
    send: (async (url, init) => {
      const request: RecordedRequest = {
        method: init?.method ?? 'GET',
        url: String(url),
        token: new Headers(init?.headers).get('authorization'),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      };
      requests.push(request);
      const reply =
        server.failure?.() ??
        answerHiddenSources(server.box.sources, server.removal_requests, request) ??
        (await server.box.answer(request)) ??
        answerHousehold(server.household, request);
      if (reply instanceof Error) throw reply;
      return reply;
    }) as typeof fetch,
    /** The changes sent, without the reads. */
    writes: () => requests.filter(({ method }) => method !== 'GET'),
  };
  return server;
}

export const offline = () => new TypeError('Failed to fetch');
