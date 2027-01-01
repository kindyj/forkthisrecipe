import { LANDING_PICTURE_SIZE, LANDING_WORDS, LEGAL_LINK_WORDS } from '@forkthisrecipe/shared';

const ICON = { path: '/icon-512.png', side_px: 512 };

/**
 * The words are drawn only where scripts are off: the app draws the same ones, and a member would
 * see them flash by on the way to the recipe box. The page around the app does not scroll, so where
 * nothing else is drawn it is let to. The colours are the browser's own for a dark page.
 */
const STYLE = `<style>
      #landing { max-width: 640px; margin: 0 auto; padding: 24px; font: 17px/1.5 sans-serif; }
      #landing img { max-width: 100%; height: auto; }
      @media (scripting: enabled) { #landing { display: none; } }
    </style>
    <noscript><style>html, body, #root { height: auto; } body { overflow: auto; }</style></noscript>`;

/** The website's page with the words of the landing page in it, for whoever runs no script. */
export function writeLandingPage(page: string, public_url: string): string {
  const with_title = replaceIn(page, /<title>[^<]*<\/title>/, writeTitle());
  const with_tags = replaceIn(with_title, '</head>', `${writeTags(public_url)}\n  </head>`);
  // The web export's own line for whoever runs no script gives way to the landing page's.
  const with_line = replaceIn(with_tags, /<noscript>[^<]*<\/noscript>/, writeScriptsOff());
  // React empties this element as it first draws the app.
  return replaceIn(with_line, '<div id="root">', `<div id="root">${writeWords()}`);
}

function replaceIn(page: string, place: string | RegExp, words: string): string {
  // Given as a function, because a `$` in plain replacement text has a meaning of its own.
  const replaced = page.replace(place, () => words);
  if (replaced === page) throw new Error(`The page of the web export has no ${String(place)}`);
  return replaced;
}

const writeTitle = () => `<title>${escapeHtml(LANDING_WORDS.title)}</title>`;

const writeScriptsOff = () => `<noscript>${escapeHtml(LANDING_WORDS.scripts_off)}</noscript>`;

function writeTags(public_url: string): string {
  const { site_name, title, description } = LANDING_WORDS;
  // The address is only in `og:url`. A canonical link would stay in the page while the visitor goes
  // on to other screens, and a browser's own share button would then share this one.
  const tags = [
    ['name', 'description', description],
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', site_name],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', `${public_url}/`],
    ['property', 'og:image', `${public_url}${ICON.path}`],
    ['property', 'og:image:width', String(ICON.side_px)],
    ['property', 'og:image:height', String(ICON.side_px)],
    ['property', 'og:image:alt', site_name],
    ['name', 'twitter:card', 'summary'],
  ] as const;
  const lines = tags.map(
    ([kind, name, content]) => `<meta ${kind}="${name}" content="${escapeHtml(content)}" />`,
  );
  return [...lines, STYLE].map((line) => `\n    ${line}`).join('');
}

function writeWords(): string {
  const { site_name, pitch, steps, sign_up, sign_in, ...sections } = LANDING_WORDS;
  const { kroger_heading, kroger, cost_heading, cost } = sections;
  const { privacy, terms } = LEGAL_LINK_WORDS;
  const { width_px, height_px } = LANDING_PICTURE_SIZE;
  // Loaded late, a picture that is never drawn is never fetched.
  const items = steps.map(
    ({ words, picture_path, picture_words }) => `
        <li>
          <p>${escapeHtml(words)}</p>
          <img src="${picture_path}" alt="${escapeHtml(picture_words)}" width="${width_px}" height="${height_px}" loading="lazy" />
        </li>`,
  );
  return `<main id="landing">
      <p>${escapeHtml(site_name)}</p>
      <h1>${escapeHtml(pitch)}</h1>
      <ol>${items.join('')}
      </ol>
      <h2>${escapeHtml(kroger_heading)}</h2>
      <p>${escapeHtml(kroger)}</p>
      <h2>${escapeHtml(cost_heading)}</h2>
      <p>${escapeHtml(cost)}</p>
      <p>${writeLink('/sign-up', sign_up)} ${writeLink('/sign-in', sign_in)}</p>
      <p>${writeLink('/privacy', privacy)} ${writeLink('/terms', terms)}</p>
    </main>`;
}

const writeLink = (path: string, words: string) => `<a href="${path}">${escapeHtml(words)}</a>`;

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
