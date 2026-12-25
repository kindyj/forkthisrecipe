import type { KrogerReturn } from '@forkthisrecipe/shared';
import type { Request } from 'express';

import { KrogerRefusedError, type Kroger, type Ports } from '../ports/index.ts';
import { takeTrip, type Trip } from './trips.ts';

/** The `scheme` in `client/app.json`, which opens the iPhone app. */
const APP_SCHEME = 'forkthisrecipe';

interface ReturnOptions extends Pick<Ports, 'database' | 'clock'> {
  kroger: Kroger;
  public_url: string;
  /** The address Kroger sent the browser to, which it wants named again. */
  redirect_uri: string;
  log_error: (error: unknown) => void;
}

/**
 * Finishes the trip of a browser that is back from Kroger, and gives the address to send it to. The
 * `state` in the request names the trip and serves once. The address
 * is made from what the trip kept and never from the request.
 */
export function tripFinisher(options: ReturnOptions) {
  const { database, clock, public_url } = options;

  return async ({ state, code, error }: Request['query']): Promise<string> => {
    const now_ms = clock.now().getTime();
    const trip = typeof state === 'string' ? takeTrip(database, state, now_ms) : undefined;
    if (!trip) return `${public_url}/?${returnQuery({ kroger_outcome: 'expired' })}`;
    const came_to: KrogerReturn =
      trip.expires_at_ms <= now_ms
        ? { kroger_outcome: 'expired' }
        : await addItems(options, trip, { code, error });
    const start = trip.returns_to === 'app' ? `${APP_SCHEME}:/` : public_url;
    return `${start}/recipes/${trip.recipe_id}?${returnQuery(came_to)}`;
  };
}

/** Uses the customer's token for this one request, and keeps it nowhere. */
async function addItems(
  { kroger, redirect_uri, log_error }: ReturnOptions,
  { code_verifier, items }: Trip,
  { code, error: refusal }: Request['query'],
): Promise<KrogerReturn> {
  if (refusal === 'access_denied') return { kroger_outcome: 'declined' };
  if (refusal !== undefined || typeof code !== 'string') {
    log_error(new Error(`Kroger sent a member back without a sign-in (${reasonOf(refusal)}).`));
    return { kroger_outcome: 'sign_in_failed' };
  }

  let customer_token: string | undefined;
  try {
    customer_token = await kroger.exchangeCode({ code, code_verifier, redirect_uri });
  } catch (error) {
    log_error(error);
  }
  if (customer_token === undefined) return { kroger_outcome: 'sign_in_failed' };

  try {
    await kroger.addToCart(customer_token, items);
  } catch (error) {
    log_error(error);
    return { kroger_outcome: error instanceof KrogerRefusedError ? 'not_added' : 'unsure' };
  }
  const kroger_items = items.reduce((total, { quantity }) => total + quantity, 0);
  return { kroger_outcome: 'added', kroger_items };
}

/** Such as `invalid_scope`. Anybody can write an address, so only a word of that form is logged. */
const reasonOf = (refusal: string | string[] | undefined) =>
  typeof refusal === 'string' && /^[a-z_]{1,40}$/.test(refusal) ? refusal : 'no reason given';

function returnQuery({ kroger_outcome, kroger_items }: KrogerReturn): URLSearchParams {
  return new URLSearchParams({
    kroger_outcome,
    ...(kroger_items !== undefined && { kroger_items: String(kroger_items) }),
  });
}
