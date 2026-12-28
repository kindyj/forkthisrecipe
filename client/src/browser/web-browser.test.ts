import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';

import { browserFor, webBrowser } from './index.ts';

function standIn(context: TestContext, name: string, value: unknown) {
  const own = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  context.after(() => {
    if (own) Object.defineProperty(globalThis, name, own);
    else Reflect.deleteProperty(globalThis, name);
  });
}

test('there is a browser on the website, and none in the iPhone app', () => {
  assert.equal(browserFor('web'), webBrowser);
  assert.equal(browserFor('ios'), undefined);
});

test('taking the query leaves the address and its history entry without it', (context) => {
  const replaced: unknown[][] = [];
  standIn(context, 'window', {
    location: { pathname: '/some/page', search: '?code=4%2Fa%2Bb&state=s', hash: '#part' },
    history: {
      state: { id: 'entry-1' },
      replaceState: (...entry: unknown[]) => void replaced.push(entry),
    },
  });

  const query = webBrowser.takeQuery();

  assert.deepEqual(Object.fromEntries(query), { code: '4/a+b', state: 's' });
  assert.deepEqual(replaced, [[{ id: 'entry-1' }, '', '/some/page']]);
});

test('leaving goes to the address in this tab, and the origin is the page’s own', (context) => {
  const visited: string[] = [];
  const location = {
    origin: 'https://example.test',
    assign: (address: string) => void visited.push(address),
  };
  standIn(context, 'window', { location });
  webBrowser.leaveFor('https://elsewhere.test/?a=1');
  assert.deepEqual(visited, ['https://elsewhere.test/?a=1']);
  assert.equal(webBrowser.origin, 'https://example.test');
});

test('keeps a text for the tab until it is removed', async (context) => {
  const texts = new Map<string, string>();
  standIn(context, 'sessionStorage', {
    getItem: (key: string) => texts.get(key) ?? null,
    setItem: (key: string, text: string) => void texts.set(key, text),
    removeItem: (key: string) => void texts.delete(key),
  });
  const { tab_storage } = webBrowser;
  assert.equal(await tab_storage.read('word'), null);
  await tab_storage.write('word', 'kept');
  assert.equal(await tab_storage.read('word'), 'kept');
  await tab_storage.remove('word');
  assert.equal(texts.size, 0);
});

test('takes its random bytes from the browser’s own generator', (context) => {
  standIn(context, 'crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(7) });
  assert.deepEqual(webBrowser.randomBytes(3), new Uint8Array([7, 7, 7]));
});

test('makes new random bytes each time, and the SHA-256 of a text', async () => {
  const [first, second] = [webBrowser.randomBytes(32), webBrowser.randomBytes(32)];
  assert.equal(first.length, 32);
  assert.notDeepEqual(first, second);
  assert.deepEqual(
    Buffer.from(await webBrowser.sha256('a text')),
    createHash('sha256').update('a text').digest(),
  );
});

test('copies a text to the clipboard, and fails where the browser has none', async (context) => {
  const copied: string[] = [];
  standIn(context, 'navigator', {
    clipboard: { writeText: async (text: string) => void copied.push(text) },
  });
  await webBrowser.copyText('a text');
  assert.deepEqual(copied, ['a text']);
  standIn(context, 'navigator', {});
  await assert.rejects(webBrowser.copyText('a text'));
});

/** As much of an element as is looked at, and whether it was taken out. */
function smallElement(name: string, given: Record<string, string> = {}) {
  const attributes = new Map(Object.entries(given));
  return {
    ...{ name, attributes, is_removed: false },
    remove() {
      this.is_removed = true;
    },
    getAttribute: (key: string) => attributes.get(key) ?? null,
    setAttribute: (key: string, value: string) => void attributes.set(key, value),
    removeAttribute: (key: string) => void attributes.delete(key),
  };
}

/** Elements that search suggestions have no use for. */
const TAKEN_OUT = [
  ...['link', 'meta', 'base', 'template', 'iframe', 'object', 'embed', 'math', 'animate', 'set'],
];

test('every link in somebody else’s HTML is made to open a tab, and what loads by itself goes', (context) => {
  const elements = [
    ...TAKEN_OUT.map((name) => smallElement(name)),
    smallElement('a', {
      ...{ href: 'HTTPS://www.google.com/search?q=1', target: '_self' },
      ...{ rel: 'opener', ping: 'https://a.example', 'xlink:href': '/account' },
    }),
    smallElement('a', { href: 'javascript:alert(1)' }),
    smallElement('area', { href: '/account' }),
    smallElement('svg', { class: 'logo' }),
    smallElement('div', { class: 'chips' }),
  ];
  const page = {
    querySelectorAll: (selector: string) =>
      elements.filter(({ name }) => selector.split(', ').includes(name)),
    head: { innerHTML: '<style></style>' },
    body: { innerHTML: '<div></div>' },
  };
  const parsed: string[][] = [];
  standIn(
    context,
    'DOMParser',
    class {
      parseFromString(...given: string[]) {
        parsed.push(given);
        return page;
      }
    },
  );

  assert.equal(webBrowser.withLinksApart('<p>'), '<style></style><div></div>');

  assert.deepEqual(parsed, [['<p>', 'text/html']]);
  assert.deepEqual(
    elements.map(({ name, is_removed }) => [name, is_removed]),
    [
      ...TAKEN_OUT.map((name) => [name, true]),
      ...['a', 'a', 'area', 'svg', 'div'].map((name) => [name, false]),
    ],
  );
  const apart = { target: '_blank', rel: 'noopener noreferrer' };
  assert.deepEqual(
    elements.slice(TAKEN_OUT.length).map(({ attributes }) => Object.fromEntries(attributes)),
    [
      { href: 'HTTPS://www.google.com/search?q=1', ...apart },
      apart,
      apart,
      { class: 'logo' },
      { class: 'chips' },
    ],
  );
});
