import { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import type { Identity } from './identity.ts';
import { failureName, type SendRequest } from './send-request.ts';

const API_VERSION = '2019-08-01';
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 100 * 1024;

interface ManagedIdentityOptions {
  /** App Service sets both of these, and changes the header's value from time to time. */
  identity_endpoint: string | undefined;
  identity_header: string | undefined;
  sendRequest?: SendRequest;
}

const replySchema = z.object({ access_token: z.string().min(1) });

/**
 * The web app's managed identity, asked for over App Service's own endpoint.
 * https://learn.microsoft.com/en-us/azure/app-service/overview-managed-identity#rest-endpoint-reference
 *
 * What it throws ends up in the server's log, so it repeats nothing that was sent or answered.
 */
export function managedIdentity({
  identity_endpoint,
  identity_header,
  sendRequest = fetch,
}: ManagedIdentityOptions): Identity {
  return {
    async accessToken(resource) {
      if (!identity_endpoint || !identity_header) {
        throw new Error('No access token: the server has no managed identity.');
      }
      const query = new URLSearchParams({ resource, 'api-version': API_VERSION });
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      let response: Response;
      try {
        response = await sendRequest(`${identity_endpoint}?${query}`, {
          headers: { 'x-identity-header': identity_header },
          redirect: 'error',
          signal,
        });
      } catch (error) {
        const failure = failureName(error);
        throw new Error(
          `No access token: the managed identity endpoint could not be reached (${failure}).`,
        );
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(
          `No access token: the managed identity endpoint answered ${response.status}.`,
        );
      }
      const answer = await readBoundedJson(response, MAX_BYTES, signal).catch((error: unknown) => {
        const failure = failureName(error);
        throw new Error(
          `No access token: the answer of the managed identity endpoint broke off (${failure}).`,
        );
      });
      const reply = replySchema.safeParse(answer);
      if (!reply.success) {
        throw new Error('No access token: the managed identity endpoint sent none.');
      }
      return reply.data.access_token;
    },
  };
}
