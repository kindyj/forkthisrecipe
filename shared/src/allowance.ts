import { z } from 'zod';

import { emailSchema } from './auth.ts';
import { cursorSchema } from './recipe-content.ts';

export const allowanceTierSchema = z.enum(['admin', 'beta', 'free']);

/** What `GET /api/ai-allowance` answers. The three numbers are null for an admin, who has no limit. */
export const aiAllowanceSchema = z.object({
  tier: allowanceTierSchema,
  uses_allowed: z.int().nonnegative().nullable(),
  uses_left: z.int().nonnegative().nullable(),
  renews_at_ms: z.int().nullable(),
});

/** What `GET /api/admin/beta-testers` answers, in order of address. */
export const betaTesterListSchema = z.object({
  beta_testers: z.array(z.object({ email: z.string(), added_at_ms: z.int() })),
  next_cursor: cursorSchema.nullable(),
});

/** `PUT /api/admin/beta-testers` and `DELETE /api/admin/beta-testers` */
export const betaTesterRequestSchema = z.object({ email: emailSchema });

export type AllowanceTier = z.infer<typeof allowanceTierSchema>;
export type AiAllowance = z.infer<typeof aiAllowanceSchema>;
export type BetaTesterList = z.infer<typeof betaTesterListSchema>;
