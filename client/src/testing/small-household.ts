import type { Household } from '@forkthisrecipe/shared';

import { noContent, refusal, type RecordedRequest } from './recorded-server';

/** The household a member is given on leaving. */
const FRESH_HOUSEHOLD_ID = '2f6b1c8e-9d4a-4b7f-a1c3-5e8d0b6a9f44';

/**
 * The household routes of the small server. It changes `household` as the server would, and
 * refuses what the server refuses there.
 */
export function answerHousehold(household: Household, { method, url }: RecordedRequest): Response {
  const path = new URL(url).pathname;
  if (method === 'GET' && path === '/api/household') return Response.json(household);
  if (method === 'POST' && path === '/api/household/leave') return leave(household);
  const member_id = /^\/api\/household\/members\/([^/]+)$/.exec(path)?.[1];
  if (method === 'DELETE' && member_id) return remove(household, member_id);
  return noContent();
}

function leave(household: Household): Response {
  if (household.members.length === 1) {
    return refusal(409, 'Nobody else is in your household, so there is none to leave.');
  }
  household.members = household.members.filter(({ id }) => id === household.signed_in_member_id);
  household.id = FRESH_HOUSEHOLD_ID;
  return Response.json(household);
}

function remove(household: Household, member_id: string): Response {
  if (!household.members.some(({ id }) => id === member_id)) {
    return refusal(404, 'That person is not in your household.');
  }
  if (household.members[0]?.id !== household.signed_in_member_id) {
    return refusal(403, 'Only the longest-standing member can remove others.');
  }
  if (member_id === household.signed_in_member_id) {
    return refusal(409, 'You cannot remove yourself. Leave the household instead.');
  }
  household.members = household.members.filter(({ id }) => id !== member_id);
  return noContent();
}
