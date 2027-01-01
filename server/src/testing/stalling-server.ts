import { once } from 'node:events';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

import { publicRequest, type SendPageRequest } from '../ports/public-request.ts';
import type { SendRequest } from '../ports/send-request.ts';

const LIMIT_MS = 400;
const LATE_MS = 2000;

interface StallingOptions {
  status?: number;
  headers?: Record<string, string>;
  /** Gives the requests that are answered in full. The others get an answer that never ends. */
  answer?: (url: string, method: string) => Response | undefined;
}

/**
 * A server on this machine whose answers start and never end, with what sends to it whatever the
 * address. Every limit of `AbortSignal.timeout` is cut to a moment during the test.
 */
export async function startStallingServer(
  t: TestContext,
  { status = 200, headers = {}, answer = () => undefined }: StallingOptions = {},
) {
  async function startAnswer(request: IncomingMessage, response: ServerResponse) {
    request.resume();
    await once(request, 'end');
    const whole = answer(request.url ?? '', request.method ?? '');
    if (whole) {
      response.writeHead(whole.status, Object.fromEntries(whole.headers)).end(await whole.text());
    } else response.writeHead(status, { 'content-type': 'text/html', ...headers }).write('{"a":');
  }
  const server = createServer((request, response) => void startAnswer(request, response));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  collectGarbage(t);
  cutLimits(t);

  const { port } = server.address() as AddressInfo;
  const here = (address: string) => {
    const { pathname, search } = new URL(address);
    return `http://127.0.0.1:${port}${pathname}${search}`;
  };
  const sendRequest: SendRequest = (url, init) => fetch(here(url), init);
  const plain = httpRequest as typeof import('node:https').request;
  const sendPublic = publicRequest(async () => [], plain);
  const sendPageRequest: SendPageRequest = (url, init) => sendPublic(here(url), init);
  return { sendRequest, sendPageRequest };
}

/** Cuts every limit of `AbortSignal.timeout` to a moment during the test. */
export function cutLimits(t: TestContext): void {
  const startLimit = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (limit_ms: number) =>
    startLimit(Math.min(limit_ms, LIMIT_MS)),
  );
}

/**
 * Collects garbage over and over. A limit that only an unreachable object listens to goes unheard
 * after a collection, which otherwise comes at any time or not at all.
 */
function collectGarbage(t: TestContext): void {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const collecting = setInterval(collect, 20);
  t.after(() => clearInterval(collecting));
}

/** What some work came to, as text, or that it was not over long after its limit. */
export function outcomeOf(work: Promise<unknown>): Promise<string> {
  const ended = work.then(
    () => 'done',
    (error: Error) => error.message,
  );
  return Promise.race([ended, wait(LATE_MS, 'still waiting')]);
}
