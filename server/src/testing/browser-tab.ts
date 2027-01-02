import { setTimeout as wait } from 'node:timers/promises';

import { startBrowser, type Devtools, type Params } from './devtools.ts';

/** The smallest picture there is: one see-through pixel. */
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const LOOKS_COUNT = 150;
const LOOK_EVERY_MS = 100;
/** For the browser to start and open its first tab, on a machine that is busy. */
const START_MS = 60_000;

/** What a page asked of another site. It is answered here, and reaches nobody. */
export interface OutsideRequest {
  url: string;
  referrer: string | undefined;
}

/**
 * The browser of this machine with one tab open on a site of this machine. Whatever the site's pages
 * and its worker ask of another site is answered by this, and what the browser refuses is kept.
 */
export async function openTab(origin: string) {
  const browser = await startBrowser();
  try {
    return await Promise.race([takeTab(browser, origin), failLate()]);
  } catch (error) {
    // One that is left running keeps the test's own process from ending.
    await browser.stop();
    throw error;
  }
}

async function failLate(): Promise<never> {
  await wait(START_MS, undefined, { ref: false });
  throw new Error(`The browser opened no tab in ${START_MS / 1000} seconds.`);
}

async function takeTab(browser: Devtools, origin: string) {
  const { send, listen } = browser;
  /** Every refusal by a content policy and every error that no script caught, in order. */
  const complaints: string[] = [];
  const outside: OutsideRequest[] = [];
  let opened_path = '';
  const complain = (text: string) => void complaints.push(`${opened_path}: ${text}`);

  listen('Audits.issueAdded', ({ issue }) => {
    const { code, details } = issue as { code: string; details: Params };
    if (code !== 'ContentSecurityPolicyIssue') return;
    const refused = details.contentSecurityPolicyIssueDetails as Params;
    complain(`refused ${String(refused.violatedDirective)} ${String(refused.blockedURL ?? '')}`);
  });
  listen('Log.entryAdded', ({ entry }) => {
    const { text } = entry as { text: string };
    if (/content security policy|content-security-policy/i.test(text)) complain(text);
  });
  listen('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    const { text, exception } = exceptionDetails as { text: string; exception?: Params };
    complain(`${text} ${String(exception?.description ?? '')}`);
  });
  listen('Fetch.requestPaused', (paused, session_id) => {
    void answer(paused, session_id).catch((error: unknown) => complain(String(error)));
  });
  let tab_found: (session_id: string) => void;
  const tab = new Promise<string>((resolve) => (tab_found = resolve));
  listen('Target.attachedToTarget', ({ sessionId, targetInfo, waitingForDebugger }) => {
    const { type, url } = targetInfo as { type: string; url: string };
    const session_id = sessionId as string;
    void watch(session_id, type, waitingForDebugger === true)
      .then(() => {
        if (type === 'page') tab_found(session_id);
      })
      .catch((error: unknown) => {
        // A frame is gone when its page is left, which can be before this has listened to it.
        if (!String(error).includes('Session with given id not found')) {
          complain(`${type} ${url}: ${String(error)}`);
        }
      });
  });

  /** Listens to a page, a frame of another site or a worker from before its first request. */
  async function watch(session_id: string, type: string, is_waiting: boolean) {
    const ask = (method: string, params?: Params) => send(method, params, session_id);
    const asked = [ask('Log.enable'), ask('Runtime.enable')];
    // A worker has no frames and no pictures, and its own requests are all for this site.
    if (type !== 'service_worker') {
      asked.push(ask('Audits.enable'), attachTo(session_id));
      asked.push(ask('Fetch.enable', { patterns: [{ urlPattern: '*' }] }));
    }
    // A worker answers some of these only once it runs, and it takes them in this order.
    if (is_waiting) asked.push(ask('Runtime.runIfWaitingForDebugger'));
    await Promise.all(asked);
  }

  const attachTo = (session_id?: string) =>
    send(
      'Target.setAutoAttach',
      { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
      session_id,
    );

  async function answer({ requestId, request, resourceType }: Params, session_id?: string) {
    const { url, headers } = request as { url: string; headers: Record<string, string> };
    if (url.startsWith(`${origin}/`) || !/^(https?|wss?):/.test(url)) {
      await send('Fetch.continueRequest', { requestId }, session_id);
      return;
    }
    outside.push({ url, referrer: headers.Referer });
    const is_picture = resourceType === 'Image';
    await send(
      'Fetch.fulfillRequest',
      {
        ...{ requestId, responseCode: 200 },
        responseHeaders: [{ name: 'Content-Type', value: is_picture ? 'image/png' : 'text/html' }],
        body: is_picture ? PIXEL : Buffer.from('<p>Another site</p>').toString('base64'),
      },
      session_id,
    );
  }

  await attachTo();
  const tab_id = await tab;
  let chosen_files: string[] = [];
  listen('Page.fileChooserOpened', ({ backendNodeId }) => {
    const chosen = { files: chosen_files, backendNodeId };
    void send('DOM.setFileInputFiles', chosen, tab_id).catch((error) => complain(String(error)));
  });
  await send('Page.enable', {}, tab_id);
  await send('Page.setInterceptFileChooserDialog', { enabled: true }, tab_id);

  /** Runs a script in the page and gives what it makes, which must be something JSON can say. */
  async function evaluate<Value>(script: string): Promise<Value> {
    // As if the member had done it, or the browser opens no file chooser.
    const asked = {
      expression: script,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    };
    const { result: made, exceptionDetails } = await send('Runtime.evaluate', asked, tab_id);
    if (exceptionDetails) throw new Error(`${script}: ${JSON.stringify(exceptionDetails)}`);
    return (made as { value: Value }).value;
  }

  /** Waits until a script in the page gives something true. */
  async function waitUntil(script: string, hoped_for: string): Promise<void> {
    for (let look = 0; look < LOOKS_COUNT; look += 1) {
      // A page that is being left has nothing to ask.
      if (await evaluate<boolean>(`Boolean(${script})`).catch(() => false)) return;
      await wait(LOOK_EVERY_MS);
    }
    const page = await evaluate<string>('location.href + "\\n" + document.body.innerText');
    throw new Error([`Never seen: ${hoped_for}`, ...complaints, page].join('\n'));
  }

  /** The element in sight that a member knows by these words. */
  const control = (selector: string, label: string) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].find((element) =>
      element.checkVisibility() &&
      [element.getAttribute('aria-label'), element.innerText?.trim()].includes(${JSON.stringify(label)}))`;

  async function press(label: string) {
    // A link above a form can have the words of its button.
    const button = `(${control('button', label)} ?? ${control('a, [role]', label)})`;
    await waitUntil(button, `a control "${label}"`);
    await evaluate(`${button}.click()`);
  }

  return {
    complaints,
    outside,
    evaluate,
    waitUntil,
    /** Waits until the page shows some words. */
    see: (words: string) =>
      waitUntil(`document.body?.innerText.includes(${JSON.stringify(words)})`, words),
    /**
     * Goes to an address, as from the address bar, and waits for words on its screen, or on the one
     * it leads to.
     */
    async open(path: string, words: string, leads_to = path.replace(/[?#].*/, '')) {
      opened_path = leads_to;
      await send('Page.navigate', { url: origin + path }, tab_id);
      const pathname = JSON.stringify(opened_path);
      await waitUntil(
        `location.pathname === ${pathname} && document.body.innerText.includes(${JSON.stringify(words)})`,
        `${words} on ${path}`,
      );
    },
    /** Presses a button that opens the browser's file chooser, and chooses files in it. */
    async pressAndChoose(label: string, files: string[]) {
      chosen_files = files;
      await press(label);
    },
    /** From the next page on, scripts run or do not. */
    setScripts: (are_on: boolean) =>
      send('Emulation.setScriptExecutionDisabled', { value: !are_on }, tab_id),
    press,
    async type(label: string, text: string) {
      const field = control('input, textarea', label);
      await waitUntil(field, `a field "${label}"`);
      await evaluate(`${field}.focus()`);
      await send('Input.insertText', { text }, tab_id);
    },
    stop: browser.stop,
  };
}
