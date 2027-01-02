import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { webBrowser } from './index.ts';

/** As much of an element as is looked at, and whether it was taken out. */
function smallElement(name: string, given: Record<string, string> = {}, textContent = '') {
  const attributes = new Map(Object.entries(given));
  return {
    ...{ name, attributes, textContent, is_removed: false, style: { cssText: '' } },
    remove() {
      this.is_removed = true;
    },
    getAttribute: (key: string) => attributes.get(key) ?? null,
    setAttribute: (key: string, value: string) => void attributes.set(key, value),
    removeAttribute: (key: string) => void attributes.delete(key),
  };
}
type SmallElement = ReturnType<typeof smallElement>;

/** Has the browser's parser give these elements, and keeps what it was asked. */
function standInParser(context: TestContext, in_head: SmallElement[], in_body: SmallElement[]) {
  const parsed: string[][] = [];
  const left = (elements: SmallElement[]) => elements.filter(({ is_removed }) => !is_removed);
  const page = {
    querySelectorAll: (selector: string) =>
      left([...in_head, ...in_body]).filter(({ name, attributes }) =>
        selector === '[style]' ? attributes.has('style') : selector.split(', ').includes(name),
      ),
    head: {
      get childNodes() {
        return left(in_head);
      },
    },
    body: {
      get childNodes() {
        return left(in_body);
      },
    },
  };
  const own = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
  class SmallParser {
    parseFromString(...given: string[]) {
      parsed.push(given);
      return page;
    }
  }
  Object.defineProperty(globalThis, 'DOMParser', { value: SmallParser, configurable: true });
  context.after(() => {
    if (own) Object.defineProperty(globalThis, 'DOMParser', own);
    else Reflect.deleteProperty(globalThis, 'DOMParser');
  });
  return parsed;
}

/** A frame that has loaded an empty page. Its window makes the style sheets its page can have. */
function smallFrame() {
  class CSSStyleSheet {
    text = '';
    replaceSync(text: string) {
      this.text = text;
    }
  }
  const shown: SmallElement[] = [];
  const contentDocument = {
    adoptedStyleSheets: [] as CSSStyleSheet[],
    body: { replaceChildren: (...nodes: SmallElement[]) => void shown.push(...nodes) },
  };
  const frame = { contentDocument, contentWindow: { CSSStyleSheet } };
  return { frame: frame as unknown as HTMLIFrameElement, contentDocument, shown };
}

/** Elements that search suggestions have no use for. */
const TAKEN_OUT = [
  ...['link', 'meta', 'base', 'template', 'iframe', 'frame', 'object', 'embed', 'math'],
  ...['animate', 'set'],
];

test('every link in somebody else’s HTML is made to open a tab, and what loads by itself goes', (t) => {
  const taken_out = TAKEN_OUT.map((name) => smallElement(name));
  const kept = [
    smallElement('a', {
      ...{ href: 'HTTPS://www.google.com/search?q=1', target: '_self' },
      ...{ rel: 'opener', ping: 'https://a.example', 'xlink:href': '/account' },
    }),
    smallElement('a', { href: 'javascript:alert(1)' }),
    smallElement('area', { href: '/account' }),
    smallElement('svg', { class: 'logo' }),
    smallElement('div', { class: 'chips' }),
  ];
  const parsed = standInParser(t, [], [...taken_out, ...kept]);
  const { frame, shown } = smallFrame();

  webBrowser.fillFrame(frame, '<p>');

  assert.deepEqual(parsed, [['<p>', 'text/html']]);
  assert.ok(taken_out.every(({ is_removed }) => is_removed));
  assert.deepEqual(shown, kept);
  const apart = { target: '_blank', rel: 'noopener noreferrer' };
  assert.deepEqual(
    kept.map(({ attributes }) => Object.fromEntries(attributes)),
    [
      { href: 'HTTPS://www.google.com/search?q=1', ...apart },
      apart,
      apart,
      { class: 'logo' },
      { class: 'chips' },
    ],
  );
});

test('its styles are taken out of the HTML, where the policy refuses them, and set by script', (t) => {
  const sheets = ['.a { color: red }', '.b { color: blue }'];
  const chip = smallElement('div', { class: 'chip', style: 'padding: 7px' });
  const [first = '', second = ''] = sheets;
  standInParser(t, [smallElement('style', {}, first)], [smallElement('style', {}, second), chip]);
  const { frame, contentDocument, shown } = smallFrame();

  webBrowser.fillFrame(frame, '<p>');

  assert.deepEqual(
    contentDocument.adoptedStyleSheets.map(({ text }) => text),
    ['body { margin: 0 }', ...sheets],
  );
  assert.deepEqual(shown, [chip]);
  assert.deepEqual(Object.fromEntries(chip.attributes), { class: 'chip' });
  assert.equal(chip.style.cssText, 'padding: 7px');
});

test('a frame that shows another site’s page is not filled', () => {
  const frame = { contentDocument: null, contentWindow: {} } as unknown as HTMLIFrameElement;
  assert.throws(() => webBrowser.fillFrame(frame, '<p>'), /another site/);
});
