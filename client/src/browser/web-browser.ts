import type { Browser } from './browser';

/** Elements that search suggestions have no use for. An `svg` stays, which can be a logo. */
const TAKEN_OUT = 'link, meta, base, template, iframe, object, embed, math, animate, set';

/** The browser's globals are reached on each call: an iPhone app has none, and storage may refuse. */
export const webBrowser: Browser = {
  get origin() {
    return window.location.origin;
  },
  tab_storage: {
    read: async (key) => sessionStorage.getItem(key),
    write: async (key, text) => sessionStorage.setItem(key, text),
    remove: async (key) => sessionStorage.removeItem(key),
  },
  randomBytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
  sha256: async (text) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
  takeQuery() {
    const { pathname, search } = window.location;
    // The router keeps its own state on the entry.
    window.history.replaceState(window.history.state, '', pathname);
    return new URLSearchParams(search);
  },
  leaveFor: (address) => window.location.assign(address),
  withLinksApart(html) {
    // A page that is only parsed loads nothing and runs nothing.
    const page = new DOMParser().parseFromString(html, 'text/html');
    for (const element of page.querySelectorAll(TAKEN_OUT)) element.remove();
    for (const link of page.querySelectorAll('a, area')) {
      if (!/^https:\/\//i.test(link.getAttribute('href') ?? '')) link.removeAttribute('href');
      link.removeAttribute('xlink:href');
      link.removeAttribute('ping');
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
    return page.head.innerHTML + page.body.innerHTML;
  },
  copyText: async (text) => navigator.clipboard.writeText(text),
};
