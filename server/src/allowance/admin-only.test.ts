import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { Request, Response } from 'express';

import { ReplyError } from '../reply-error.ts';
import { addMember } from '../testing/members.ts';
import { startTestServer, TEST_ADMIN_EMAIL, TEST_LIMITS } from '../testing/test-server.ts';
import { adminOnly } from './admin-only.ts';

test('a refusal inside an answer that waits reaches Express, which answers it', async (t) => {
  const server = await startTestServer();
  t.after(server.stop);
  const admin = addMember(server, TEST_ADMIN_EMAIL);
  const handler = adminOnly({ ...server, allowance_limits: TEST_LIMITS }, async () => {
    await nextTurn();
    throw new ReplyError(404, 'There is no such thing.');
  });
  // No more of a request than `signedIn` reads.
  const request = { get: () => `Bearer ${admin.token}` } as unknown as Request;

  // Express 5 passes a promise that a handler returns, and that rejects, to the error handler.
  const returned = handler(request, {} as Response, () => {});

  assert.ok(returned instanceof Promise);
  await assert.rejects(returned, { status: 404, message: 'There is no such thing.' });
});
