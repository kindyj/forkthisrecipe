import { emailSchema, type AiAllowance, type BetaTesterList } from '@forkthisrecipe/shared';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';

import { signedIn } from '../auth/index.ts';
import type { Database } from '../ports/index.ts';
import { PAGE_SIZE, pageOf, sentCursor } from '../pages.ts';
import { parseAddress, ReplyError } from '../reply-error.ts';
import { isAdmin, readStanding } from './limits.ts';
import type { AllowanceOptions } from './uses.ts';

const testerAddressSchema = z.object({ email: emailSchema });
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
    '/admin/beta-testers/:email',
    adminOnly((request, response) => {
      const { email } = parseAddress(testerAddressSchema, request.params);
      database.run(
        'INSERT INTO beta_testers (email, added_at_ms) VALUES (?, ?) ON CONFLICT DO NOTHING',
        ...[email, clock.now().getTime()],
      );
      response.status(204).end();
    }),
  );

  router.delete(
    '/admin/beta-testers/:email',
    adminOnly((request, response) => {
      const { email } = parseAddress(testerAddressSchema, request.params);
      database.run('DELETE FROM beta_testers WHERE email = ?', email);
      response.status(204).end();
    }),
  );

  return router;
}

function listBetaTesters(database: Database, cursor = ''): BetaTesterList {
  const rows = database.all(
    'SELECT email, added_at_ms FROM beta_testers WHERE email > ? ORDER BY email LIMIT ?',
    ...[cursor, PAGE_SIZE + 1],
  );
  const { page, next_cursor } = pageOf(testerRowsSchema.parse(rows), ({ email }) => email);
  return { beta_testers: page, next_cursor };
}
