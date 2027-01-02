import {
  KROGER_RETURN_PATH,
  type FinishKrogerTripRequest,
  type KrogerOutcome,
  type KrogerTripEnd,
} from '@forkthisrecipe/shared';
import type { Request } from 'express';

import type { SignedInMember } from '../auth/index.ts';
import { KrogerRefusedError, type Kroger, type Ports } from '../ports/index.ts';
import { hasRecipe } from '../recipes/index.ts';
import type { MemberHour } from './limits.ts';
import type { SiteDay } from './site-day.ts';
import { isTripFromApp, takeTrip, type Trip } from './trips.ts';

/** The `scheme` in `client/app.json`, which opens the iPhone app. */
const APP_SCHEME = 'forkthisrecipe';

interface FinishOptions extends Pick<Ports, 'database' | 'async_database' | 'clock'> {
  kroger: Kroger;
  cart_calls: SiteDay;
  trip_finishes: MemberHour;
  /** The address Kroger sent the browser to, which it wants named again. */
  redirect_uri: string;
  log_error: (error: unknown) => void;
}

/**
 * The page that finishes a trip, with what Kroger sent the browser back with. Nothing else in the
 * request is passed on, and nothing is changed.
 */
export async function returnAddress(
  { async_database, public_url }: Pick<Ports, 'async_database'> & { public_url: string },
  { code, state, error }: Request['query'],
): Promise<string> {
  const passed_on = new URLSearchParams();
  for (const [name, brought] of Object.entries({ code, state, error })) {
    if (typeof brought === 'string') passed_on.set(name, brought);
  }
  const is_from_app = typeof state === 'string' && (await isTripFromApp(async_database, state));
  const start = is_from_app ? `${APP_SCHEME}:/` : public_url;
  const query = passed_on.size > 0 ? `?${passed_on}` : '';
  return `${start}${KROGER_RETURN_PATH}${query}`;
}

/** What a trip ends with that added nothing, or of which nobody can tell. */
const withoutItems = (outcome: Exclude<KrogerOutcome, 'added'>) => ({
  ...{ outcome, items_count: null, modality: null },
});

/** Finishes a trip for the signed-in member who started it, once. */
export function tripFinisher(options: FinishOptions) {
  const { database, async_database, clock, trip_finishes } = options;

  return async (
    { id: member_id, household_id }: SignedInMember,
    { state, ...brought }: FinishKrogerTripRequest,
  ): Promise<KrogerTripEnd> => {
    const now_ms = clock.now().getTime();
    const trip = await takeTrip(async_database, {
      ...{ state, member_id, household_id, now_ms },
      countFinish: () => trip_finishes.add(member_id),
    });
    if (!trip) return { ...withoutItems('expired'), recipe_id: null };
    const end =
      trip.expires_at_ms <= now_ms
        ? withoutItems('expired')
        : await addItems(options, trip, brought);
    const { recipe_id } = trip;
    // Looked for only now, since it may have been removed while Kroger was asked.
    return {
      ...end,
      recipe_id: hasRecipe(database, { household_id, recipe_id }) ? recipe_id : null,
    };
  };
}

/** Uses the customer's token for this one request, and keeps it nowhere. */
async function addItems(
  { kroger, cart_calls, redirect_uri, log_error }: FinishOptions,
  { code_verifier, items, modality }: Trip,
  { code, error: refusal }: Omit<FinishKrogerTripRequest, 'state'>,
): Promise<Omit<KrogerTripEnd, 'recipe_id'>> {
  if (refusal === 'access_denied') return withoutItems('declined');
  if (refusal !== undefined || code === undefined) {
    log_error(new Error(`Kroger sent a member back without a sign-in (${reasonOf(refusal)}).`));
    return withoutItems('sign_in_failed');
  }

  cart_calls.check(1);
  let customer_token: string | undefined;
  try {
    customer_token = await kroger.exchangeCode({ code, code_verifier, redirect_uri });
  } catch (error) {
    log_error(error);
  }
  if (customer_token === undefined) return withoutItems('sign_in_failed');

  // Counted only now, so that a code Kroger does not take uses up nothing.
  cart_calls.add(1);
  try {
    await kroger.addToCart(customer_token, { items, modality: modality ?? undefined });
  } catch (error) {
    log_error(error);
    return withoutItems(error instanceof KrogerRefusedError ? 'not_added' : 'unsure');
  }
  const items_count = items.reduce((total, { quantity }) => total + quantity, 0);
  return { outcome: 'added', items_count, modality };
}

/** Such as `invalid_scope`. Anybody can write one, so only a word of that form is logged. */
const reasonOf = (refusal: string | undefined) =>
  refusal !== undefined && /^[a-z_]{1,40}$/.test(refusal) ? refusal : 'no reason given';
