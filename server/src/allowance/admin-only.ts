import type { Request, RequestHandler, Response } from 'express';

import { signedIn } from '../auth/index.ts';
import type { Ports } from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';
import { isAdmin, type AllowanceLimits } from './limits.ts';

interface AdminOptions extends Pick<Ports, 'database' | 'clock'> {
  allowance_limits: AllowanceLimits;
}

/**
 * Wraps a route that is for an admin. It refuses anybody else before it reads anything of the
 * request, so that the answer tells nothing about it.
 */
export function adminOnly(
  options: AdminOptions,
  answer: (request: Request, response: Response) => void | Promise<void>,
): RequestHandler {
  return signedIn(options, (member, request, response) => {
    if (!isAdmin(options.allowance_limits, member)) {
      throw new ReplyError(403, 'Only an admin can do that.');
    }
    // Returned, so that what an async answer refuses is answered.
    return answer(request, response);
  });
}
