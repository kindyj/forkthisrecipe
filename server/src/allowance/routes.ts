import {
  betaTesterRequestSchema,
  type AiAllowance,
  type BetaTesterList,
} from '@forkthisrecipe/shared';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';

import { signedIn } from '../auth/index.ts';
import type { Database } from '../ports/index.ts';
import { PAGE_SIZE, pageOf, sentCursor } from '../pages.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { isAdmin, readStanding } from './limits.ts';
import type { AllowanceOptions } from './uses.ts';

const testerRowsSchema = z.array(z.object({ email: z.string(), added_at_ms: z.int() }));

export function allowanceRoutes(options: AllowanceOptions): Router {
  const { database, clock, allowance_limits } = options;
  const router = Router();

  router.get(
    '/ai-allowance',
    signedIn(options, (member, _request, response) => {
      const now_ms = clock.now().getTime();
      const standing = readStanding(database, allowance_limits, { member, now_ms });
      const { tier, uses_allowed, uses_left, renews_at_ms } = standing;
      const reply: AiAllowance = { tier, uses_allowed, uses_left, renews_at_ms };
      response.json(reply);
    }),
  );

  /** Refuses before it reads anything of the request, so that the answer tells nothing about it. */
  const adminOnly = (answer: (request: Request, response: Response) => void): RequestHandler =>
    signedIn(options, (member, request, response) => {
      if (!isAdmin(allowance_limits, member)) {
        throw new ReplyError(403, 'Only an admin can do that.');
      }
      answer(request, response);
    });

  router.get(
    '/admin/beta-testers',
    adminOnly((request, response) => {
      response.json(listBetaTesters(database, sentCursor(request)));
    }),
  );

  router.put(
    '/admin/beta-testers',
    adminOnly((request, response) => {
      const { email } = parseBody(betaTesterRequestSchema, request.body);
      database.run(
        'INSERT INTO beta_testers (email, added_at_ms) VALUES (?, ?) ON CONFLICT DO NOTHING',
        ...[email, clock.now().getTime()],
      );
      response.status(204).end();
    }),
  );

  router.delete(
    '/admin/beta-testers',
    adminOnly((request, response) => {
      const { email } = parseBody(betaTesterRequestSchema, request.body);
      database.run('DELETE FROM beta_testers WHERE email = ?', email);
      response.status(204).end();
    }),
  );

  return router;
}

/** The cursor is how many were shown, since an email address does not belong in a URL. */
function listBetaTesters(database: Database, cursor = '0'): BetaTesterList {
  if (!/^\d{1,9}$/.test(cursor)) {
    throw new ReplyError(400, 'cursor: Send back a cursor this list gave.');
  }
  const shown = Number(cursor);
  const rows = database.all(
    'SELECT email, added_at_ms FROM beta_testers ORDER BY email LIMIT ? OFFSET ?',
    ...[PAGE_SIZE + 1, shown],
  );
  const { page, next_cursor } = pageOf(testerRowsSchema.parse(rows), () =>
    String(shown + PAGE_SIZE),
  );
  return { beta_testers: page, next_cursor };
}
