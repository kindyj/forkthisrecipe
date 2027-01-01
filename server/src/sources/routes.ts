import { removalRequestSchema } from '@forkthisrecipe/shared';
import { Router } from 'express';

import { adminOnly, type AllowanceLimits } from '../allowance/index.ts';
import type { CountAttempt } from '../auth/index.ts';
import { sentCursor } from '../pages.ts';
import type { Ports } from '../ports/index.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { listHiddenSources, restoreSource } from './hidden-sources.ts';
import { requestRemoval } from './removal.ts';
import { findSource } from './sources.ts';

interface SourceOptions extends Ports {
  public_url: string;
  allowance_limits: AllowanceLimits;
  countAttempt: CountAttempt;
}

/**
 * A source is open to everybody, and so is asking for its removal. Only an admin sees the hidden
 * ones and restores them.
 */
export function sourceRoutes(options: SourceOptions): Router {
  const { database, countAttempt } = options;
  const router = Router();

  router.get('/sources/:source_id', (request, response) => {
    countAttempt('source', request);
    const source = findSource(database, String(request.params.source_id));
    if (!source || source.is_hidden) throw new ReplyError(404, 'There is no such recipe.');
    response.json(source);
  });

  router.post('/removal-requests', (request, response) => {
    const asked = parseBody(removalRequestSchema, request.body);
    countAttempt('removal_request', request);
    requestRemoval(options, asked);
    response.status(204).end();
  });

  router.get(
    '/admin/hidden-sources',
    adminOnly(options, (request, response) => {
      response.json(listHiddenSources(database, sentCursor(request)));
    }),
  );

  router.post(
    '/admin/hidden-sources/:source_id/restore',
    adminOnly(options, (request, response) => {
      if (!restoreSource(database, String(request.params.source_id))) {
        throw new ReplyError(404, 'There is no such hidden page.');
      }
      response.status(204).end();
    }),
  );

  return router;
}
