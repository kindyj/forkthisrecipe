import { createHash } from 'node:crypto';

import type { Browser } from '@/browser';
import { memoryStorage } from './memory-storage';

/** A browser tab at an address, for a test to look into: what the tab keeps and where it was sent. */
export function smallBrowser(path = '/', kept = new Map<string, string>()) {
  const origin = 'https://example.test';
  const browser = {
    origin,
    kept,
    tab_storage: memoryStorage(kept),
    address: `${origin}${path}`,
    left_for: [] as string[],
    copied: [] as string[],
    randomBytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
    // Not `crypto.subtle`, whose answer comes from another thread, later than a test waits.
    sha256: async (text: string) => new Uint8Array(createHash('sha256').update(text).digest()),
    takeQuery() {
      const { pathname, searchParams } = new URL(browser.address);
      browser.address = `${origin}${pathname}`;
      return searchParams;
    },
    leaveFor: (address: string) => void browser.left_for.push(address),
    // There is no parser here. What the browser's own makes of it is seen in a browser.
    withLinksApart: (html: string) => `<!-- links apart -->${html}`,
    copyText: async (text: string) => void browser.copied.push(text),
  };
  return browser satisfies Browser;
}
