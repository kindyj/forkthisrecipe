import type { Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { join } from 'node:path';

import type { Express } from 'express';

import type { AllowanceLimits } from '../allowance/index.ts';
import { createApp } from '../app.ts';
import { migrate } from '../migrations.ts';
import { movableClock } from '../ports/fixed-clock.ts';
import type { Ports } from '../ports/index.ts';
import { memoryMail } from '../ports/memory-mail.ts';
import { openSqliteDatabases } from '../ports/sqlite-database.ts';
import { interruptibleDatabases } from './interruptible-database.ts';
import {
  standInPageReader,
  standInRecipeAi,
  standInVideoFacts,
  standInVideoFiles,
} from './recipe-ports.ts';
import { writeUntilClosed } from './separate-pieces.ts';

export const TEST_NOW = '2026-01-02T03:04:05.000Z';
export const TEST_ADMIN_EMAIL = 'admin@example.test';
export const TEST_LIMITS: AllowanceLimits = {
  admin_emails: [TEST_ADMIN_EMAIL],
  beta_uses_per_day: 20,
  free_uses_per_month: 5,
  site_uses_per_day: 300,
};
export const TEST_PUBLIC_URL = 'https://site.example.test';

interface Sending {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

interface TestSettings {
  port?: number;
  web_dir?: string;
  visitor_header?: string;
  public_url?: string;
  allowance_limits?: AllowanceLimits;
}

export type TestServer = Awaited<ReturnType<typeof startTestServer>>;

/** The whole app on a free port of this machine, with an in-memory database and a clock a test moves. */
export async function startTestServer(
  ports: Partial<Ports> = {},
  { port: first_port = 0, ...settings }: TestSettings = {},
) {
  const { database, async_database } = interruptibleDatabases(openSqliteDatabases(':memory:'));
  migrate(database);
  const clock = movableClock(TEST_NOW);
  const mail = memoryMail();
  const recipe_ai = standInRecipeAi();
  const page_reader = standInPageReader();
  const video_facts = standInVideoFacts();
  const video_files = standInVideoFiles();
  const logged_errors: unknown[] = [];
  const app = createApp({
    ports: {
      ...{
        database,
        async_database,
        clock,
        mail,
        recipe_ai,
        page_reader,
        video_facts,
        video_files,
      },
      ...ports,
    },
    web_dir: join(import.meta.dirname, 'web-export'),
    public_url: TEST_PUBLIC_URL,
    allowance_limits: TEST_LIMITS,
    log_error: (error) => logged_errors.push(error),
    ...settings,
  });
  const { server, port } = await listenWhereFetchReaches(app, first_port);
  const request = (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', ...init });

  return {
    app,
    database,
    async_database,
    clock,
    mail,
    recipe_ai,
    page_reader,
    video_facts,
    video_files,
    logged_errors,
    request,
    /** Sends JSON to a path below `/api`, signed in when given a token. */
    api: (method: string, path: string, { token, body, headers }: Sending = {}) =>
      request(`/api${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    /**
     * Posts a body in pieces of one byte, which `fetch` is far too slow for, for as long as the
     * server reads it. Gives what was answered once the server has closed the connection.
     */
    postInBytes: (path: string, token: string) =>
      new Promise<string>((resolve) => {
        let answer = '';
        const socket = connect({ port, host: '127.0.0.1', noDelay: true });
        socket.on('data', (part) => (answer += part.toString()));
        // The server may close it before all is sent.
        socket.on('error', () => {});
        socket.on('close', () => resolve(answer));
        const headers = ['Host: x', `Authorization: Bearer ${token}`, 'Transfer-Encoding: chunked'];
        socket.write([`POST ${path} HTTP/1.1`, ...headers, '', ''].join('\r\n'));
        writeUntilClosed(socket, '1\r\nA\r\n');
      }),
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      database.close();
    },
  };
}

/**
 * The ports `fetch` refuses, by the standard, that a system may give out as free. Windows can give
 * any from 1024 up. https://fetch.spec.whatwg.org/#port-blocking
 */
const PORTS_FETCH_REFUSES = [
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
];

/** Listens on this machine only. Port 0 asks the system for a free one. */
async function listenWhereFetchReaches(
  app: Express,
  wanted_port: number,
): Promise<{ server: Server; port: number }> {
  const server = app.listen(wanted_port, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const { port } = server.address() as AddressInfo;
  if (!PORTS_FETCH_REFUSES.includes(port)) return { server, port };
  try {
    return await listenWhereFetchReaches(app, 0);
  } finally {
    // Held until now, so that the system could not give the same port again.
    server.close();
  }
}
