import type { HealthReply } from '@forkthisrecipe/shared';
import { Router } from 'express';

import type { Ports } from '../ports/index.ts';

export function healthRoutes({
  async_database,
  clock,
}: Pick<Ports, 'async_database' | 'clock'>): Router {
  const router = Router();

  router.get('/health', async (_request, response) => {
    await async_database.get('SELECT 1');
    const reply: HealthReply = { status: 'ok', checked_at: clock.now().toISOString() };
    response.json(reply);
  });

  return router;
}
