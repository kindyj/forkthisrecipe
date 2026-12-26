import { LANDING_WORDS } from '@forkthisrecipe/shared';

/**
 * Names the browser's page. The server names it for the landing page at `/`, and the browser keeps
 * that page for opening every other screen too, so the name is set again. An iPhone app has no page.
 */
export function namePage(is_landing: boolean): void {
  if (typeof document === 'undefined') return;
  document.title = is_landing ? LANDING_WORDS.title : LANDING_WORDS.site_name;
}
