import { z } from 'zod';

import { emailSchema } from './auth.ts';
import { recipeContentSchema } from './recipe-content.ts';

/** Who a source is by and where it is. Shown wherever something that came from it is. */
export const creditSchema = z.object({
  /** The public page is `/r/<source_id>`. */
  source_id: z.uuid(),
  kind: z.enum(['youtube', 'web']),
  /** The original video or page. */
  url: z.string(),
  /** The original's own title, or the one the AI gave the recipe where it has none. */
  title: z.string(),
  creator_name: z.string().nullable(),
  /** Always an https address when there is one. */
  creator_url: z.string().nullable(),
  /** A hidden source has no public page. A household that saved it keeps its copy. */
  is_hidden: z.boolean(),
});

/** What `GET /api/sources/:source_id` answers, signed in or not. */
export const sourceSchema = creditSchema.extend({
  content: recipeContentSchema,
  created_at_ms: z.int(),
});

/** `POST /api/removal-requests` */
export const removalRequestSchema = z.object({
  /** The original link, or the address of the source's public page. */
  address: z.string().trim().min(1).max(2000),
  reason: z.string().trim().min(1).max(2000),
  contact_email: emailSchema.nullable().default(null),
});

export type Credit = z.infer<typeof creditSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type RemovalRequest = z.input<typeof removalRequestSchema>;
