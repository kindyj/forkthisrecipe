import type { Recreation } from '@forkthisrecipe/shared';
import { Router } from 'express';

import { adminOnly, type AllowanceLimits } from '../allowance/index.ts';
import type { CountAttempt } from '../auth/index.ts';
import type { Ports } from '../ports/index.ts';
import { sentCursor } from '../pages.ts';
import { ReplyError } from '../reply-error.ts';
import { findRecreation, listRecreations, removeRecreation } from './recreations.ts';

interface RecreationRouteOptions extends Ports {
  allowance_limits: AllowanceLimits;
  countAttempt: CountAttempt;
}

export function recreationRoutes(options: RecreationRouteOptions): Router {
  const { database, countAttempt } = options;
  const router = Router();

  /** Open to everybody, as a source is. */
  router.get('/recreations/:recreation_id', (request, response) => {
    countAttempt('source', request);
    const kept = findRecreation(database, String(request.params.recreation_id));
    if (!kept) throw noSuchRecreation();
    response.json(kept satisfies Recreation);
  });

  router.get(
    '/admin/recreations',
    adminOnly(options, (request, response) => {
      response.json(listRecreations(database, sentCursor(request)));
    }),
  );

  router.delete(
    '/admin/recreations/:recreation_id',
    adminOnly(options, (request, response) => {
      const is_known = removeRecreation(database, String(request.params.recreation_id));
      if (!is_known) throw noSuchRecreation();
      response.status(204).end();
    }),
  );

  return router;
}

function noSuchRecreation(): ReplyError {
  return new ReplyError(404, 'There is no such recipe.');
}
