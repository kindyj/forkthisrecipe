import {
  betaTesterRequestSchema,
  type AiAllowance,
  type BetaTesterList,
} from '@forkthisrecipe/shared';
import { Router } from 'express';
import { z } from 'zod';

import { signedIn } from '../auth/index.ts';
import type { Reader } from '../ports/index.ts';
import { PAGE_SIZE, pageOf, sentCursor } from '../pages.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { adminOnly } from './admin-only.ts';
import { readStanding } from './limits.ts';
import type { AllowanceOptions } from './uses.ts';

const testerRowsSchema = z.array(z.object({ email: z.string(), added_at_ms: z.int() }));

export function allowanceRoutes(options: AllowanceOptions): Router {
  const { async_database, clock, allowance_limits } = options;
  const router = Router();

  router.get(
    '/ai-allowance',
    signedIn(options, async (member, _request, response) => {
      const now_ms = clock.now().getTime();
      const standing = await readStanding(async_database, allowance_limits, { member, now_ms });
      const { tier, uses_allowed, uses_left, renews_at_ms } = standing;
      const reply: AiAllowance = { tier, uses_allowed, uses_left, renews_at_ms };
      response.json(reply);
    }),
  );

  router.get(
    '/admin/beta-testers',
    adminOnly(options, async (request, response) => {
      response.json(await listBetaTesters(async_database, sentCursor(request)));
    }),
  );

  router.put(
    '/admin/beta-testers',
    adminOnly(options, async (request, response) => {
      const { email } = parseBody(betaTesterRequestSchema, request.body);
      await async_database.run(
        'INSERT INTO beta_testers (email, added_at_ms) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        ...[email, clock.now().getTime()],
      );
      response.status(204).end();
    }),
  );

  router.delete(
    '/admin/beta-testers',
    adminOnly(options, async (request, response) => {
      const { email } = parseBody(betaTesterRequestSchema, request.body);
      await async_database.run('DELETE FROM beta_testers WHERE email = $1', email);
      response.status(204).end();
    }),
  );

  return router;
}

/** The cursor is how many were shown, since an email address does not belong in a URL. */
async function listBetaTesters(database: Reader, cursor = '0'): Promise<BetaTesterList> {
  if (!/^\d{1,9}$/.test(cursor)) {
    throw new ReplyError(400, 'cursor: Send back a cursor this list gave.');
  }
  const shown = Number(cursor);
  const rows = await database.all(
    'SELECT email, added_at_ms FROM beta_testers ORDER BY email LIMIT $1 OFFSET $2',
    ...[PAGE_SIZE + 1, shown],
  );
  const { page, next_cursor } = pageOf(testerRowsSchema.parse(rows), () =>
    String(shown + PAGE_SIZE),
  );
  return { beta_testers: page, next_cursor };
}
