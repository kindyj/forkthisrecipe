import { FACEBOOK_HOSTS, pageFromFacebook } from './facebook-page.ts';
import { INSTAGRAM_HOSTS, pageFromInstagram } from './instagram-page.ts';
import type { PageContent } from './page-reader.ts';

/** A site whose pages keep their text somewhere of their own. */
export interface PageSite {
  /** Its names. Whatever is under one of them is the site too. */
  hosts: string[];
  /** What the page at an address of it says. With no text and no video there is nothing for a visitor. */
  pageFromHtml(html: string, url: string): PageContent;
}

const SITES: PageSite[] = [
  { hosts: FACEBOOK_HOSTS, pageFromHtml: pageFromFacebook },
  { hosts: INSTAGRAM_HOSTS, pageFromHtml: pageFromInstagram },
];

/** The site a host belongs to, if it is one of those read in a way of their own. */
export function findPageSite(host: string): PageSite | undefined {
  return SITES.find(({ hosts }) => isWithinAny(host, hosts));
}

/** Whether a host is one of these names or is under one. */
export function isWithinAny(host: string, names: string[]): boolean {
  const bare_host = host.replace(/\.$/, '');
  return names.some((name) => bare_host === name || bare_host.endsWith(`.${name}`));
}
