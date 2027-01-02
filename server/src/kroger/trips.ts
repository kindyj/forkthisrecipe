import { randomBytes } from 'node:crypto';

import {
  krogerItemSchema,
  krogerModalitySchema,
  startKrogerTripRequestSchema,
  type KrogerItem,
  type StartKrogerTripRequest,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import { createToken, hashToken } from '../auth/index.ts';
import type { AsyncDatabase, Reader, Transaction } from '../ports/index.ts';
import { parseBody } from '../reply-error.ts';

const tripRowSchema = z.object({
  code_verifier: z.string(),
  items: z.string().transform((items) => z.array(krogerItemSchema).parse(JSON.parse(items))),
  modality: krogerModalitySchema.nullable(),
  recipe_id: z.string(),
  expires_at_ms: z.int(),
});

export type Trip = z.infer<typeof tripRowSchema>;

interface NewTrip extends StartKrogerTripRequest {
  member_id: string;
  household_id: string;
  now_ms: number;
}

/**
 * Keeps what a member chose until the browser is back from Kroger. The member has one trip at most,
 * so a new one ends the last. The state is given out and only its hash is kept. The transaction is
 * the one in which the caller looked for the recipe.
 */
export async function startTrip(
  transaction: Transaction,
  { member_id, household_id, recipe_id, items, modality, returns_to, now_ms }: NewTrip,
): Promise<{ state: string; code_verifier: string }> {
  const { token: state, token_hash, expires_at_ms } = createToken('kroger_trip', now_ms);
  const code_verifier = randomBytes(32).toString('base64url');
  const kept_items = JSON.stringify(items);
  await transaction.run(
    'DELETE FROM kroger_trips WHERE member_id = $1 OR expires_at_ms <= $2',
    ...[member_id, now_ms],
  );
  await transaction.run(
    `INSERT INTO kroger_trips (state_hash, member_id, household_id, code_verifier, items,
       recipe_id, returns_to, expires_at_ms, modality) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    ...[token_hash, member_id, household_id, code_verifier, kept_items],
    ...[recipe_id, returns_to, expires_at_ms, modality ?? null],
  );
  return { state, code_verifier };
}

/** Whether the member of an open trip left from the iPhone app. */
export async function isTripFromApp(reader: Reader, state: string): Promise<boolean> {
  const row = await reader.get(
    "SELECT 1 FROM kroger_trips WHERE state_hash = $1 AND returns_to = 'app'",
    hashToken(state),
  );
  return row !== undefined;
}

interface TakenTrip {
  state: string;
  member_id: string;
  household_id: string;
  now_ms: number;
  /** Called when there is such a trip. The trip stays open if this throws. */
  countFinish: () => void;
}

/**
 * The trip this member started in this household, which is deleted here, so that its state serves
 * once. It may have expired: look at `expires_at_ms`. Every other expired trip is deleted too.
 */
export async function takeTrip(
  async_database: AsyncDatabase,
  { state, member_id, household_id, now_ms, countFinish }: TakenTrip,
): Promise<Trip | undefined> {
  return await async_database.transaction(async (transaction) => {
    const row = await transaction.get(
      `DELETE FROM kroger_trips WHERE state_hash = $1 AND member_id = $2 AND household_id = $3
       RETURNING code_verifier, items, modality, recipe_id, expires_at_ms`,
      ...[hashToken(state), member_id, household_id],
    );
    if (row) countFinish();
    await transaction.run('DELETE FROM kroger_trips WHERE expires_at_ms <= $1', now_ms);
    return row && tripRowSchema.parse(row);
  });
}

/**
 * The same product chosen for two ingredients is one item, of both quantities. Answers 400 when that
 * is more than one trip can add.
 */
export function mergeItems(items: KrogerItem[]): KrogerItem[] {
  const quantities = new Map<string, number>();
  for (const { upc, quantity } of items) {
    quantities.set(upc, (quantities.get(upc) ?? 0) + quantity);
  }
  const merged = [...quantities].map(([upc, quantity]) => ({ upc, quantity }));
  return parseBody(startKrogerTripRequestSchema.pick({ items: true }), { items: merged }).items;
}
