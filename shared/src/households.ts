import { z } from 'zod';

import { emailSchema } from './auth.ts';

/** What `GET /api/household` answers, and every route that changes which household that is. */
export const householdSchema = z.object({
  id: z.uuid(),
  /** The longest-standing first. That one may remove the others. */
  members: z.array(z.object({ id: z.uuid(), email: z.string(), joined_at_ms: z.int() })),
  signed_in_member_id: z.uuid(),
});

/** `POST /api/household/invitations` */
export const invitationRequestSchema = z.object({ email: emailSchema });

/** `POST /api/invitations/accept` */
export const acceptInvitationRequestSchema = z.object({
  token: z.string().min(1).max(100),
  /** Needed when the member is the last one in the household they would leave. */
  is_household_deletion_confirmed: z.boolean().default(false),
});

export type Household = z.infer<typeof householdSchema>;
export type AcceptInvitationRequest = z.infer<typeof acceptInvitationRequestSchema>;
