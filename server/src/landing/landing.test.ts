import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { LANDING_WORDS } from '@forkthisrecipe/shared';

import { startTestServer, TEST_PUBLIC_URL } from '../testing/test-server.ts';
import { escapeHtml, writeLandingPage } from './page.ts';

/** The website's own page, before Expo adds its scripts. */
const CLIENT_PAGE = readFileSync(
  new URL('../../../client/public/index.html', import.meta.url),
  'utf8',
);

/** The words between the tags of a page's body, as somebody without scripts reads them. */
const readBody = (page: string) =>
  page
    .slice(page.indexOf('<body>'))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ');

/** What a page's tags say, by the name or property of each. */
const readTags = (page: string) =>
  Object.fromEntries(
    [...page.matchAll(/<meta (?:name|property)="([^"]*)" content="([^"]*)" \/>/g)].map(
      ([, name = '', content = '']) => [name, content],
    ),
  );

async function openSite(t: { after: (stop: () => Promise<void>) => void }, public_url?: string) {
  const server = await startTestServer({}, public_url === undefined ? {} : { public_url });
  t.after(server.stop);
  return server;
}

test('the page sent for / says what the site is, before any script runs', async (t) => {
  const server = await openSite(t);
  const response = await server.request('/');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/html/);
  const page = await response.text();
  const { title, description, pitch, steps, ...sections } = LANDING_WORDS;
  const { kroger_heading, kroger, cost_heading, cost } = sections;

  assert.deepEqual(page.match(/<title>.*?<\/title>/g), [`<title>${title}</title>`]);
  assert.deepEqual(readTags(page), {
    description,
    'og:type': 'website',
    'og:site_name': 'Fork This Recipe',
    'og:title': title,
    'og:description': description,
    'og:url': `${TEST_PUBLIC_URL}/`,
    'og:image': `${TEST_PUBLIC_URL}/icon-512.png`,
    'og:image:width': '512',
    'og:image:height': '512',
    'og:image:alt': 'Fork This Recipe',
    'twitter:card': 'summary',
  });
  const in_order = [
    ...[pitch, ...steps.map((step) => step.words)],
    ...[kroger_heading, kroger, cost_heading, cost],
  ];
  const places = in_order.map((words) => readBody(page).indexOf(words));
  assert.ok(!places.includes(-1), readBody(page));
  assert.deepEqual(
    places,
    places.toSorted((one, other) => one - other),
  );
  const links = [...page.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)];
  assert.deepEqual(
    links.map(([, path, words]) => [path, words]),
    [
      ['/sign-up', 'Sign up'],
      ['/sign-in', 'Sign in'],
      ['/privacy', 'Privacy policy'],
      ['/terms', 'Terms of use'],
    ],
  );
});

test('a visitor with scripts off reads at / what to turn JavaScript on for', async (t) => {
  const readNoscript = (page: string) =>
    [...page.matchAll(/<noscript>(?!<style>)(.*?)<\/noscript>/g)].map(([, words = '']) =>
      words.trim(),
    );
  const line = 'Turn on JavaScript to sign up or sign in.';
  assert.deepEqual(readNoscript(writeLandingPage(CLIENT_PAGE, TEST_PUBLIC_URL)), [line]);
  const server = await openSite(t);
  assert.deepEqual(readNoscript(await (await server.request('/')).text()), [line]);
});

test('a question mark after / changes nothing in the page', async (t) => {
  const server = await openSite(t);
  const plain = await (await server.request('/')).text();
  assert.equal(await (await server.request('/?from=<b>mail</b>')).text(), plain);
});

test('every other screen is sent the page as it was built', async (t) => {
  const server = await openSite(t);
  const built = await (await server.request('/index.html')).text();
  for (const path of ['/sign-in', '/recipes/1', '/r/00000000-0000-4000-8000-000000000001']) {
    assert.equal(await (await server.request(path)).text(), built, path);
  }
});

test('robots.txt and the sitemap name the public screens by the address of the site', async (t) => {
  const server = await openSite(t, 'https://other.example.test');
  const robots = await server.request('/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type') ?? '', /^text\/plain/);
  assert.equal(
    await robots.text(),
    'User-agent: *\nAllow: /\n\nSitemap: https://other.example.test/sitemap.xml\n',
  );

  const sitemap = await server.request('/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.match(sitemap.headers.get('content-type') ?? '', /^application\/xml/);
  const addresses = [...(await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g)];
  assert.deepEqual(
    addresses.map(([, address]) => address),
    ['/', '/privacy', '/terms'].map((path) => `https://other.example.test${path}`),
  );
});

test('text is escaped for a page', () => {
  assert.equal(
    escapeHtml('salt & <b>"pepper"</b>'),
    'salt &amp; &lt;b&gt;&quot;pepper&quot;&lt;/b&gt;',
  );
  assert.equal(escapeHtml('&lt;'), '&amp;lt;');
});

test('the tags of the page escape the address of the site', () => {
  const page = writeLandingPage(CLIENT_PAGE, 'https://site.example.test/a&b<c>"d"');
  const escaped = 'https://site.example.test/a&amp;b&lt;c&gt;&quot;d&quot;';
  assert.ok(page.includes(`<meta property="og:url" content="${escaped}/" />`));
  assert.ok(page.includes(`<meta property="og:image" content="${escaped}/icon-512.png" />`));
});

test('the sitemap escapes the address of the site', async (t) => {
  const server = await openSite(t, 'https://site.example.test/a&b');
  const sitemap = await (await server.request('/sitemap.xml')).text();
  assert.ok(sitemap.includes('<loc>https://site.example.test/a&amp;b/privacy</loc>'));
  assert.ok(!sitemap.includes('a&b'));
});

test("the words go into the client's own page, which keeps everything else it had", () => {
  const page = writeLandingPage(CLIENT_PAGE, TEST_PUBLIC_URL);
  const body = readBody(page);
  assert.ok(body.includes(LANDING_WORDS.pitch));
  assert.ok(page.indexOf('<div id="root"><main') > page.indexOf('<body>'));
  for (const line of CLIENT_PAGE.split('\n')) {
    if (/<title>|<\/head>|<noscript>|id="root"/.test(line)) continue;
    assert.ok(page.includes(line), line);
  }
});

test('the pictures and the icon the page names are files of the website', () => {
  const page = writeLandingPage(CLIENT_PAGE, TEST_PUBLIC_URL);
  const pictures = [...page.matchAll(/<img src="([^"]*)"/g)].map(([, path]) => path);
  assert.equal(pictures.length, 3);
  for (const path of [...pictures, '/icon-512.png']) {
    assert.ok(existsSync(new URL(`../../../client/public${path}`, import.meta.url)), path);
  }
});

test('a page with nowhere to put the words is refused', () => {
  for (const missing of ['<title>', '</head>', '<noscript>', '<div id="root">']) {
    assert.throws(
      () => writeLandingPage(CLIENT_PAGE.replace(missing, ''), TEST_PUBLIC_URL),
      /The page of the web export has no/,
      missing,
    );
  }
});
