import { betaTesterRequestSchema } from '@forkthisrecipe/shared';

import { noContent } from './recorded-server';

/** The admin's routes of who tests. */
export function answerBetaTesters(box: { beta_testers: string[] }, method: string, body: unknown) {
  if (method === 'GET') {
    const beta_testers = box.beta_testers.map((kept) => ({ email: kept, added_at_ms: 1 }));
    return Response.json({ beta_testers, next_cursor: null });
  }
  const { email } = betaTesterRequestSchema.parse(body);
  const others = box.beta_testers.filter((kept) => kept !== email);
  box.beta_testers = method === 'PUT' ? [...others, email].sort() : others;
  return noContent();
}
