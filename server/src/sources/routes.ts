import { removalRequestSchema } from '@forkthisrecipe/shared';
import { Router } from 'express';

import type { CountAttempt } from '../auth/index.ts';
import type { Ports } from '../ports/index.ts';
import { parseBody, ReplyError } from '../reply-error.ts';
import { requestRemoval } from './removal.ts';
import { findSource } from './sources.ts';

interface SourceOptions extends Ports {
  public_url: string;
  countAttempt: CountAttempt;
}

/** Open to everybody: a source is public, and so is asking for its removal. */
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

  return router;
}
