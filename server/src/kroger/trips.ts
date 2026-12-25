import { randomBytes } from 'node:crypto';

import {
  krogerItemSchema,
  startKrogerTripRequestSchema,
  type KrogerItem,
  type StartKrogerTripRequest,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import { createToken, hashToken } from '../auth/index.ts';
import type { Database } from '../ports/index.ts';

const tripRowSchema = z.object({
  code_verifier: z.string(),
  items: z.string().transform((items) => z.array(krogerItemSchema).parse(JSON.parse(items))),
  recipe_id: z.string(),
  returns_to: startKrogerTripRequestSchema.shape.returns_to,
  expires_at_ms: z.int(),
});

export type Trip = z.infer<typeof tripRowSchema>;

interface NewTrip extends StartKrogerTripRequest {
  member_id: string;
  now_ms: number;
}

/**
 * Keeps what a member chose until the browser is back from Kroger. The member has one trip at most,
 * so a new one ends the last. The state is given out and only its hash is kept.
 */
export function startTrip(
  database: Database,
  { member_id, recipe_id, items, returns_to, now_ms }: NewTrip,
): { state: string; code_verifier: string } {
  const { token: state, token_hash, expires_at_ms } = createToken('kroger_trip', now_ms);
  const code_verifier = randomBytes(32).toString('base64url');
  const kept_items = JSON.stringify(mergeItems(items));
  database.transaction(() => {
    database.run(
      'DELETE FROM kroger_trips WHERE member_id = ? OR expires_at_ms <= ?',
      ...[member_id, now_ms],
    );
    database.run(
      `INSERT INTO kroger_trips (state_hash, member_id, code_verifier, items, recipe_id,
         returns_to, expires_at_ms) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ...[token_hash, member_id, code_verifier, kept_items, recipe_id, returns_to, expires_at_ms],
    );
  });
  return { state, code_verifier };
}

/**
 * The trip a state belongs to, which is deleted here, so that the state serves once. It may have
 * expired: look at `expires_at_ms`. Every other expired trip is deleted too.
 */
export function takeTrip(database: Database, state: string, now_ms: number): Trip | undefined {
  return database.transaction(() => {
    const state_hash = hashToken(state);
    const row = database.get(
      `SELECT code_verifier, items, recipe_id, returns_to, expires_at_ms
       FROM kroger_trips WHERE state_hash = ?`,
      state_hash,
    );
    database.run(
      'DELETE FROM kroger_trips WHERE state_hash = ? OR expires_at_ms <= ?',
      ...[state_hash, now_ms],
    );
    return row && tripRowSchema.parse(row);
  });
}

/** The same product chosen for two ingredients is one item, of both quantities. */
function mergeItems(items: KrogerItem[]): KrogerItem[] {
  const quantities = new Map<string, number>();
  for (const { upc, quantity } of items) {
    quantities.set(upc, (quantities.get(upc) ?? 0) + quantity);
  }
  return [...quantities].map(([upc, quantity]) => ({ upc, quantity }));
}
