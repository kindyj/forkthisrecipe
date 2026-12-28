import { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import type { Clock } from './clock.ts';
import { KrogerRefusedError, type Kroger } from './kroger.ts';
import { readProduct, readStore } from './kroger-readings.ts';
import { failureName, type SendRequest } from './send-request.ts';

// Fixed here, so that nothing the server reads can send a secret elsewhere.
const API_URL = 'https://api.kroger.com/v1';
const TOKEN_URL = `${API_URL}/connect/oauth2/token`;
const TIMEOUT_MS = 10_000;
/** Each product comes with all its pictures, in several sizes. */
const MAX_BYTES = 1024 * 1024;
const PRODUCTS_FOR_EACH_TERM = 3;
/**
 * At a store some may be sold out or not sold the way the member wants, so there are more to pick
 * from. Kroger gives up to 50, which makes a long answer of matches that fit the term less and less.
 */
const PRODUCTS_FOR_EACH_TERM_AT_STORE = 20;
const STORES_FOR_EACH_ZIP_CODE = 20;
const STORE_RADIUS_MILES = 25;
/** A token is not used in its last minute, so that it does not end on its way. */
const TOKEN_MARGIN_MS = 60_000;

interface KrogerOptions {
  client_id: string;
  client_secret: string;
  clock: Clock;
  sendRequest?: SendRequest | undefined;
}

const reasonSchema = z.string().regex(/^[\w.-]{1,60}$/);
/** Signing in and the rest of the API say what is wrong in two forms. */
const refusalSchema = z.union([
  z.object({ error: reasonSchema }).transform(({ error }) => error),
  z.object({ errors: z.object({ code: reasonSchema }) }).transform(({ errors }) => errors.code),
]);
const customerTokenSchema = z.object({ access_token: z.string().min(1) });
const appTokenSchema = customerTokenSchema.extend({ expires_in: z.number() });
const listSchema = z.object({ ['data']: z.array(z.unknown()) });

/**
 * Reaches Kroger's public API over HTTPS. What it relies on, and where that was read, is in
 * docs/decisions/0010-kroger-cart.md.
 *
 * What it throws ends up in the server's log, so it names only the kind of failure.
 */
export function krogerHttp({
  client_id,
  client_secret,
  clock,
  sendRequest = fetch,
}: KrogerOptions): Kroger {
  const basic = Buffer.from(`${client_id}:${client_secret}`).toString('base64');
  let app_token: { token: string; ends_at_ms: number } | undefined;
  let app_token_coming: Promise<string> | undefined;

  async function ask(url: string, init: RequestInit & { signal: AbortSignal }): Promise<Response> {
    try {
      return await sendRequest(url, { ...init, redirect: 'error' });
    } catch (error) {
      throw unreachable(error);
    }
  }

  const askForToken = (form: Record<string, string>, signal: AbortSignal) =>
    ask(TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: `Basic ${basic}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
      signal,
    });

  async function fetchAppToken(): Promise<string> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const form = { grant_type: 'client_credentials', scope: 'product.compact' };
    const response = await askForToken(form, signal);
    if (!response.ok) throw answered(response.status, await refusalReason(response, signal));
    const { access_token, expires_in } = await readAnswer(response, appTokenSchema, signal);
    const ends_at_ms = clock.now().getTime() + expires_in * 1000 - TOKEN_MARGIN_MS;
    app_token = { token: access_token, ends_at_ms };
    return access_token;
  }

  /**
   * The app's own token, kept in memory. Searches that run together wait for the same one, each no
   * longer than its own `signal` allows.
   */
  async function appToken(signal: AbortSignal): Promise<string> {
    if (app_token && clock.now().getTime() < app_token.ends_at_ms) return app_token.token;
    app_token_coming ??= fetchAppToken().finally(() => {
      app_token_coming = undefined;
    });
    return untilEnded(signal, app_token_coming);
  }

  /** What Kroger lists for a query, or undefined when it answers with one of the statuses refused. */
  async function askForList(
    path: string,
    query: Record<string, string>,
    { signal, refused_statuses }: { signal: AbortSignal; refused_statuses: number[] },
  ): Promise<unknown[] | undefined> {
    const authorization = `Bearer ${await appToken(signal)}`;
    const headers = { authorization, accept: 'application/json' };
    const response = await ask(`${API_URL}${path}?${new URLSearchParams(query)}`, {
      headers,
      signal,
    });
    if (refused_statuses.includes(response.status)) {
      response.body?.cancel().catch(() => {});
      return undefined;
    }
    if (response.status === 401) app_token = undefined;
    if (!response.ok) throw answered(response.status, await refusalReason(response, signal));
    return (await readAnswer(response, listSchema, signal)).data;
  }

  return {
    signInAddress({ state, code_challenge, redirect_uri }) {
      const query = new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri,
        state,
        code_challenge,
        code_challenge_method: 'S256',
      });
      // Apart from the others, which `URLSearchParams` encodes: Kroger refuses `cart.basic%3Awrite`.
      return `${API_URL}/connect/oauth2/authorize?scope=cart.basic:write&${query}`;
    },

    async findStores(zip_code, signal) {
      const query = {
        'filter.zipCode.near': zip_code,
        'filter.radiusInMiles': String(STORE_RADIUS_MILES),
        'filter.limit': String(STORES_FOR_EACH_ZIP_CODE),
      };
      const stores = await askForList('/locations', query, { signal, refused_statuses: [400] });
      return (stores ?? []).flatMap(readStore);
    },

    async findProducts({ term, store_id }, signal) {
      const has_store = store_id !== undefined;
      const limit = has_store ? PRODUCTS_FOR_EACH_TERM_AT_STORE : PRODUCTS_FOR_EACH_TERM;
      const query = {
        'filter.term': term,
        'filter.limit': String(limit),
        ...(has_store && { 'filter.locationId': store_id }),
      };
      const refused_statuses = has_store ? [400, 404] : [400];
      const products = await askForList('/products', query, { signal, refused_statuses });
      return products?.flatMap((product) => readProduct(product, { has_store })).slice(0, limit);
    },

    async exchangeCode(grant) {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const response = await askForToken({ ...grant, grant_type: 'authorization_code' }, signal);
      if (!response.ok) {
        const reason = await refusalReason(response, signal);
        if (reason === 'invalid_grant') return undefined;
        throw answered(response.status, reason);
      }
      return (await readAnswer(response, customerTokenSchema, signal)).access_token;
    },

    async addToCart(customer_token, { items, modality }) {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const response = await ask(`${API_URL}/cart/add`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${customer_token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          items: items.map((item) => ({ ...item, ...(modality && { modality }) })),
        }),
        signal,
      });
      if (!response.ok) throw answered(response.status, await refusalReason(response, signal));
      response.body?.cancel().catch(() => {});
    },
  };
}

/** Waits for work that others may be waiting for too, until `signal` ends the wait. */
async function untilEnded<Outcome>(signal: AbortSignal, work: Promise<Outcome>): Promise<Outcome> {
  let end = () => {};
  const ended = new Promise<never>((_resolve, reject) => {
    end = () => reject(unreachable(signal.reason));
  });
  signal.addEventListener('abort', end, { once: true });
  if (signal.aborted) end();
  try {
    return await Promise.race([work, ended]);
  } finally {
    signal.removeEventListener('abort', end);
  }
}

const problemWords = (reason: string) => `Kroger could not be used: ${reason}.`;

function unreachable(error: unknown): Error {
  return new Error(problemWords(`it could not be reached (${failureName(error)})`));
}

/** After a 5xx it is not known what Kroger did. Any other answer that is not a success is a no. */
function answered(status: number, reason: string): Error {
  const words = problemWords(`it answered ${status} (${reason})`);
  return status >= 500 ? new Error(words) : new KrogerRefusedError(words);
}

/** Such as `invalid_client`. A proxy in between may answer with something other than JSON. */
async function refusalReason(response: Response, signal: AbortSignal): Promise<string> {
  const body = await readBoundedJson(response, MAX_BYTES, signal).catch(() => undefined);
  return refusalSchema.safeParse(body).data ?? 'no reason given';
}

async function readAnswer<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
  signal: AbortSignal,
): Promise<z.output<Schema>> {
  const body = await readBoundedJson(response, MAX_BYTES, signal).catch((error: unknown) => {
    throw unreachable(error);
  });
  const answer = schema.safeParse(body);
  if (!answer.success) throw new Error(problemWords('its answer could not be read'));
  return answer.data;
}
