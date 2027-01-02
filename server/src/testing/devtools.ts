import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';

/** Where the browsers built on Chromium are, on GitHub's runners first. */
const BROWSER_PATHS = [
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];

/** What the browser does of its own accord is off, and no name leads off this machine. */
const ARGUMENTS = [
  ...['--headless=new', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check'],
  ...['--disable-background-networking', '--disable-component-update', '--disable-sync'],
  ...['--disable-extensions', '--disable-gpu', '--mute-audio', '--window-size=1000,1400'],
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
];

export type Params = Record<string, unknown>;

interface Message extends Partial<Record<'result', Params>> {
  id?: number;
  method?: string;
  params?: Params;
  error?: { message: string };
  sessionId?: string;
}

type Listener = (params: Params, session_id: string | undefined) => void;

export type Devtools = Awaited<ReturnType<typeof startBrowser>>;

/**
 * Starts the browser of this machine without a window, in a profile of its own, and speaks the
 * DevTools protocol to it over two pipes, so that it opens no port. One that is missing is an error,
 * never a skipped test. https://chromedevtools.github.io/devtools-protocol/
 */
export async function startBrowser() {
  const path = BROWSER_PATHS.find((candidate) => existsSync(candidate));
  if (path === undefined) throw new Error(`No browser at ${BROWSER_PATHS.join(', ')}`);
  const profile = await mkdtemp(join(tmpdir(), 'forkthisrecipe-browser-'));
  const browser = spawn(path, [...ARGUMENTS, `--user-data-dir=${profile}`, 'about:blank'], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  });
  const has_ended = new Promise<void>((resolve) => {
    browser.once('exit', () => resolve());
    browser.once('error', () => resolve());
  });
  const [, , , commands, answers] = browser.stdio as [null, null, null, Writable, Readable];
  const waiting = new Map<number, (message: Message) => void>();
  const listeners = new Map<string, Listener>();
  let last_id = 0;
  let unread = '';

  answers.setEncoding('utf8').on('data', (text: string) => {
    const messages = (unread + text).split('\0');
    unread = messages.pop() ?? '';
    for (const message of messages) read(JSON.parse(message) as Message);
  });
  // The browser closes its ends as it ends, which `has_ended` tells of.
  commands.on('error', () => {});
  void has_ended.then(() => {
    for (const answer of waiting.values()) answer({ error: { message: 'The browser has ended.' } });
  });

  function read({ id, method, params = {}, sessionId, ...answer }: Message) {
    if (id !== undefined) waiting.get(id)?.(answer);
    else if (method !== undefined) listeners.get(method)?.(params, sessionId);
  }

  return {
    /** Sends a command to one page or worker, or to the browser itself, and gives its answer. */
    send(method: string, params: Params = {}, session_id?: string): Promise<Params> {
      last_id += 1;
      const id = last_id;
      return new Promise((resolve, reject) => {
        waiting.set(id, ({ result: given = {}, error }) => {
          waiting.delete(id);
          if (error) reject(new Error(`${method}: ${error.message}`));
          else resolve(given);
        });
        commands.write(`${JSON.stringify({ id, method, params, sessionId: session_id })}\0`);
      });
    },
    /** Has every event of one name told to one listener. */
    listen: (method: string, listener: Listener) => void listeners.set(method, listener),
    /** Ends the browser, every process of it, and deletes what it kept. */
    async stop() {
      commands.write(`${JSON.stringify({ id: 0, method: 'Browser.close' })}\0`);
      const kill_timer = setTimeout(() => browser.kill('SIGKILL'), 10_000);
      await has_ended;
      clearTimeout(kill_timer);
      // Windows lets go of the files of a process a moment after it has ended.
      await rm(profile, { recursive: true, maxRetries: 20, retryDelay: 250 });
    },
  };
}
