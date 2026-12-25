import {
  acceptInvitationRequestSchema,
  invitationRequestSchema,
  type Household,
} from '@forkthisrecipe/shared';
import { Router } from 'express';

import { signedIn, type CountAttempt, type SignedInMember } from '../auth/index.ts';
import type { Database, Ports } from '../ports/index.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { acceptInvitation, sendInvitation } from './invitations.ts';
import { createHousehold, listMembers, moveMember } from './membership.ts';

interface HouseholdOptions extends Ports {
  public_url: string;
  countAttempt: CountAttempt;
}

export function householdRoutes(options: HouseholdOptions): Router {
  const { database, clock, countAttempt } = options;
  const router = Router();

  router.get(
    '/household',
    signedIn(options, (member, _request, response) => {
      response.json(readHousehold(database, member));
    }),
  );

  router.post(
    '/household/invitations',
    signedIn(options, async (member, request, response) => {
      const { email } = parseBody(invitationRequestSchema, request.body);
      countAttempt('invitation', request);
      await sendInvitation(options, member, email);
      response.status(204).end();
    }),
  );

  router.post(
    '/invitations/accept',
    signedIn(options, (member, request, response) => {
      const accepting = parseBody(acceptInvitationRequestSchema, request.body);
      const now_ms = clock.now().getTime();
      const household_id = acceptInvitation(database, member, { ...accepting, now_ms });
      response.json(readHousehold(database, { ...member, household_id }));
    }),
  );

  router.post(
    '/household/leave',
    signedIn(options, (member, _request, response) => {
      if (listMembers(database, member.household_id).length === 1) {
        throw new ReplyError(409, 'Nobody else is in your household, so there is none to leave.');
      }
      const household_id = moveToFreshHousehold(options, member);
      response.json(readHousehold(database, { ...member, household_id }));
    }),
  );

  router.delete(
    '/household/members/:member_id',
    signedIn(options, (member, request, response) => {
      const { household_id } = member;
      const members = listMembers(database, household_id);
      const leaving = members.find(({ id }) => id === request.params.member_id);
      if (!leaving) throw new ReplyError(404, 'That person is not in your household.');
      if (members[0]?.id !== member.id) {
        throw new ReplyError(403, 'Only the longest-standing member can remove others.');
      }
      if (leaving.id === member.id) {
        throw new ReplyError(409, 'You cannot remove yourself. Leave the household instead.');
      }
      moveToFreshHousehold(options, { ...leaving, household_id });
      response.status(204).end();
    }),
  );

  return router;
}

function moveToFreshHousehold(
  { database, clock }: Pick<Ports, 'database' | 'clock'>,
  member: SignedInMember,
): string {
  const now_ms = clock.now().getTime();
  return database.transaction(() => {
    const household_id = createHousehold(database, now_ms);
    moveMember(database, member, { household_id, now_ms });
    return household_id;
  });
}

function readHousehold(database: Database, member: SignedInMember): Household {
  return {
    id: member.household_id,
    members: listMembers(database, member.household_id),
    signed_in_member_id: member.id,
  };
}
