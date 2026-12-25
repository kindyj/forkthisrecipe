import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { Readable } from 'node:stream';

import { PageError } from './page-reader.ts';
import { isPublicAddress } from './public-address.ts';

/** Gives every IP address a host name leads to. */
export type ResolveHost = (host: string) => Promise<string[]>;

/** Sends one GET request. A redirect is given back as it is, never followed. */
export type SendPageRequest = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>;

const STATUSES_WITHOUT_BODY = [204, 205, 304];

/** The addresses of a host, or a `PageError` if any of them is not public. */
export async function resolvePublicHost(host: string, resolveHost: ResolveHost): Promise<string[]> {
  const addresses = await resolveHost(host);
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
    throw new PageError('it is not on the public internet');
  }
  return addresses;
}

/**
 * Sends requests that can only connect to public machines. The connection itself looks the name up
 * here, so the addresses that are checked are the ones it connects to. An address in place of a name
 * is never looked up: check it first.
 */
export function publicRequest(
  resolveHost: ResolveHost,
  startRequest: typeof httpsRequest = httpsRequest,
): SendPageRequest {
  const lookup: LookupFunction = (host, { all }, done) => {
    resolvePublicHost(host, resolveHost).then(
      (addresses) => {
        const found = addresses.map((address) => ({
          address,
          family: address.includes(':') ? 6 : 4,
        }));
        const [first] = found;
        if (all || !first) done(null, found);
        else done(null, first.address, first.family);
      },
      (error: Error) => done(error, []),
    );
  };

  return (url, { headers, signal }) =>
    new Promise((resolve, reject) => {
      const sending = startRequest(
        url,
        // A connection of its own, so that none made for something else is used again.
        { agent: false, lookup, signal, headers: { ...headers, 'accept-encoding': 'identity' } },
        (message) => {
          try {
            const status = message.statusCode ?? 0;
            const has_body = !STATUSES_WITHOUT_BODY.includes(status);
            const { location, 'content-type': content_type } = message.headers;
            const kept = Object.entries({ location, 'content-type': content_type });
            if ((message.headers['content-encoding'] ?? 'identity') !== 'identity') {
              throw new PageError('it is compressed, which was not asked for');
            }
            resolve(
              new Response(has_body ? (Readable.toWeb(message) as ReadableStream) : null, {
                status,
                headers: kept.flatMap(([name, value]) =>
                  value === undefined ? [] : [[name, value] as [string, string]],
                ),
              }),
            );
            if (!has_body) message.resume();
          } catch (error) {
            sending.destroy();
            reject(error);
          }
        },
      );
      sending.on('error', (error) => reject(signal.aborted ? signal.reason : error));
      sending.end();
    });
}
