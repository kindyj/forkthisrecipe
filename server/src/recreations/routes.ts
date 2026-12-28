import type { Recreation } from '@forkthisrecipe/shared';
import { Router } from 'express';

import { adminOnly, type AllowanceLimits } from '../allowance/index.ts';
import type { CountAttempt } from '../auth/index.ts';
import type { Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { findRecreation, removeRecreation } from './recreations.ts';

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
    if (!kept || kept.is_removed) throw noSuchRecreation();
    const { recreation_id, dish_name, maker_name, content } = kept;
    const reply: Recreation = { recreation_id, dish_name, maker_name, content };
    response.json(reply);
  });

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
