import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { pipeline, Readable, type Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

import { PageError } from './page-reader.ts';
import { isPublicAddress } from './public-address.ts';

/** Gives every IP address a host name leads to. */
export type ResolveHost = (host: string) => Promise<string[]>;

/** Sends one GET request. A redirect is given back as it is, never followed. */
export type SendPageRequest = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>;

/** What undoes each encoding a page may come in. */
const DECODERS = new Map<string, () => Transform>([
  ['gzip', createGunzip],
  ['deflate', createInflate],
  ['br', createBrotliDecompress],
]);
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
        {
          agent: false,
          lookup,
          signal,
          headers: { ...headers, 'accept-encoding': [...DECODERS.keys()].join(', ') },
        },
        (message) => {
          try {
            const status = message.statusCode ?? 0;
            const has_body = !STATUSES_WITHOUT_BODY.includes(status);
            const { location, 'content-type': content_type } = message.headers;
            const kept = Object.entries({
              location,
              'content-type': content_type,
              // The length of what comes is known only when nothing has to be undone.
              'content-length': isEncoded(message) ? undefined : message.headers['content-length'],
            });
            resolve(
              new Response(has_body ? (Readable.toWeb(decoded(message)) as ReadableStream) : null, {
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

/** The body as it was before it was compressed. It is undone only as fast as it is read. */
function decoded(message: IncomingMessage): Readable {
  if (!isEncoded(message)) return message;
  const decoder = DECODERS.get(encodingOf(message))?.();
  if (!decoder) throw new PageError('it is in an encoding that was not asked for');
  // Whoever reads the decoder is told of a failure, and one that stops early ends the connection.
  return pipeline(message, decoder, () => {});
}

function encodingOf({ headers }: IncomingMessage): string {
  return headers['content-encoding']?.trim().toLowerCase() ?? 'identity';
}

function isEncoded(message: IncomingMessage): boolean {
  return encodingOf(message) !== 'identity';
}
