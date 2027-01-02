import { Router } from 'express';

import { escapeHtml } from './page.ts';

/** The screens for a search engine to find. A source's public page is not among them. */
const FOUND_PATHS = ['/', '/privacy', '/terms'];

interface LandingOptions {
  /** What `writeLandingPage` made of the web export's page. */
  page: string;
  /** Where people open the site, with no slash at the end. */
  public_url: string;
}

/** The page at `/`, and the two files that tell a search engine what to read. */
export function landingRoutes({ page, public_url }: LandingOptions): Router {
  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${public_url}/sitemap.xml\n`;
  const sitemap = writeSitemap(public_url);
  const routes = Router();

  routes.get('/', (_request, response) => {
    response.set('Cache-Control', 'no-cache').type('html').send(page);
  });
  routes.get('/robots.txt', (_request, response) => {
    response.set('Cache-Control', 'no-cache').type('text/plain').send(robots);
  });
  routes.get('/sitemap.xml', (_request, response) => {
    response.set('Cache-Control', 'no-cache').type('application/xml').send(sitemap);
  });
  return routes;
}

function writeSitemap(public_url: string): string {
  const entries = FOUND_PATHS.map(
    (path) => `  <url><loc>${escapeHtml(public_url + path)}</loc></url>\n`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('')}</urlset>
`;
}
