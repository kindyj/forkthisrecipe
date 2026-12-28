/**
 * As much of a browser's document as React needs to put a screen on a page and change it. It has
 * no layout or styles, and its one kind of event is a key: otherwise a test works a screen through
 * the props of its controls.
 */
type KeyListener = (event: SmallKeyEvent) => void;

/** As much of a browser's keyboard event as React and react-native-web read. */
interface SmallKeyEvent {
  type: 'keydown' | 'keyup';
  key: string;
  repeat: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  target: SmallNode;
  defaultPrevented: boolean;
  cancelBubble: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

/** What listens for events on one node of the page, or on the document. */
function smallListeners() {
  const added: { type: string; listener: KeyListener; is_capture: boolean }[] = [];
  return {
    addEventListener(type: string, listener: KeyListener, options?: unknown) {
      const is_capture = options === true || (options as { capture?: boolean })?.capture === true;
      added.push({ type, listener, is_capture });
    },
    removeEventListener(type: string, listener: KeyListener) {
      const index = added.findIndex((one) => one.type === type && one.listener === listener);
      if (index >= 0) added.splice(index, 1);
    },
    hear(event: SmallKeyEvent, is_capture: boolean) {
      for (const one of [...added]) {
        if (one.type === event.type && one.is_capture === is_capture) one.listener(event);
      }
    },
  };
}

export class SmallNode {
  childNodes: SmallNode[] = [];
  attributes = new Map<string, string>();
  parentNode: SmallNode | null = null;
  /** What was set on it directly. Most styles are in the sheet that its classes name. */
  style: Record<string, unknown> = { setProperty: () => undefined };
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  nodeType: number;
  nodeName: string;
  nodeValue: string;
  ownerDocument: unknown;
  listeners = smallListeners();

  constructor(nodeType: number, nodeName: string, nodeValue = '') {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.nodeValue = nodeValue;
    this.ownerDocument = small_document;
  }

  get tagName() {
    return this.nodeName;
  }
  get firstChild(): SmallNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): SmallNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get textContent(): string {
    return this.nodeValue + this.childNodes.map(({ textContent }) => textContent).join(' ');
  }
  set textContent(text: string) {
    this.childNodes = text === '' ? [] : [new SmallNode(3, '#text', text)];
  }

  /** It and everything in it, in the order of the page. */
  get all(): SmallNode[] {
    return [this, ...this.childNodes.flatMap(({ all }) => all)];
  }

  /** Every link in it, by its words. */
  get links(): { label: string; href: string | undefined }[] {
    if (this.nodeName === 'A')
      return [{ label: this.textContent, href: this.attributes.get('href') }];
    return this.childNodes.flatMap(({ links }) => links);
  }

  /** The address of every frame in it. */
  get frames(): (string | undefined)[] {
    if (this.nodeName === 'IFRAME') return [this.attributes.get('src')];
    return this.childNodes.flatMap(({ frames }) => frames);
  }

  appendChild(child: SmallNode) {
    return this.insertBefore(child, null);
  }
  insertBefore(child: SmallNode, next: SmallNode | null) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    const index = next ? this.childNodes.indexOf(next) : this.childNodes.length;
    this.childNodes.splice(index, 0, child);
    return child;
  }
  removeChild(child: SmallNode) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
    // As in a browser, what has the focus loses it when it leaves the page.
    if (child.all.some((node) => node === small_document.activeElement)) {
      small_document.activeElement = null;
    }
    return child;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  /** As in a browser, a control that is disabled does not take the focus. */
  focus() {
    if (this.attributes.get('aria-disabled') !== 'true') small_document.activeElement = this;
  }
  addEventListener(type: string, listener: KeyListener, options?: unknown) {
    this.listeners.addEventListener(type, listener, options);
  }
  removeEventListener(type: string, listener: KeyListener) {
    this.listeners.removeEventListener(type, listener);
  }
}

class SmallFrame {}

const document_listeners = smallListeners();

const small_document = {
  nodeType: 9,
  /** What has the keyboard's focus. */
  activeElement: null as SmallNode | null,
  /** What the browser's tab says. */
  title: '',
  /** The page's own element, whose background shows around the app. */
  documentElement: { style: { backgroundColor: '', colorScheme: '' } },
  /** The page's `theme-color`, the one tag of its head that the app changes. */
  theme_color: {
    content: '',
    setAttribute(_name: 'content', color: string) {
      this.content = color;
    },
  },
  querySelector: (selector: string) =>
    selector === 'meta[name="theme-color"]' ? small_document.theme_color : null,
  createElement: (name: string) => new SmallNode(1, name.toUpperCase()),
  createTextNode: (text: string) => new SmallNode(3, '#text', text),
  addEventListener: document_listeners.addEventListener,
  removeEventListener: document_listeners.removeEventListener,
  defaultView: { HTMLIFrameElement: SmallFrame, getSelection: () => null },
};

/** Down or up on a node, heard on the way down to it and on the way back up, as in a browser. */
function sendKeyEvent(target: SmallNode, type: SmallKeyEvent['type'], init: KeyInit) {
  const event: SmallKeyEvent = {
    ...{ repeat: false, altKey: false, ctrlKey: false, metaKey: false },
    ...init,
    ...{ type, target, defaultPrevented: false, cancelBubble: false },
    preventDefault: () => void (event.defaultPrevented = true),
    stopPropagation: () => void (event.cancelBubble = true),
  };
  const path = [document_listeners];
  for (let node: SmallNode | null = target; node; node = node.parentNode) {
    path.splice(1, 0, node.listeners);
  }
  // The container the screen is in has no parent, so it comes right after the document.
  for (const listeners of path) if (!event.cancelBubble) listeners.hear(event, true);
  for (const listeners of path.reverse()) if (!event.cancelBubble) listeners.hear(event, false);
  return event;
}

export type KeyInit = Pick<SmallKeyEvent, 'key'> &
  Partial<Pick<SmallKeyEvent, 'repeat' | 'altKey' | 'ctrlKey' | 'metaKey'>>;

/**
 * Presses and lets go of a key where the keyboard's focus is. Says whether the page kept the press
 * from the browser, which would otherwise scroll on a Space or an arrow.
 */
export function sendKey(init: KeyInit) {
  const target = small_document.activeElement;
  if (!target) throw new Error('Nothing has the focus.');
  const { defaultPrevented } = sendKeyEvent(target, 'keydown', init);
  // As in a browser, the key comes up wherever the focus has gone meanwhile.
  sendKeyEvent(small_document.activeElement ?? target, 'keyup', init);
  return defaultPrevented;
}

/** The colour the page last gave the browser's own bar. */
export const themeColor = () => small_document.theme_color.content;

/** What a screen reader calls the control that has the focus. */
export const focusedLabel = () =>
  small_document.activeElement?.attributes.get('aria-label') ??
  small_document.activeElement?.textContent;

/** The name the page was last given. */
export const pageTitle = () => small_document.title;

/** An empty element to put a screen in. */
export function smallContainer() {
  const small_window = {
    document: small_document,
    ...small_document.defaultView,
    event: undefined,
  };
  Object.assign(globalThis, { window: small_window, document: small_document });
  return small_document.createElement('div');
}
