import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pageFromHtml } from './page-text.ts';

const linked = (value: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const RECIPE = {
  '@type': 'Recipe',
  name: 'Pancakes',
  recipeIngredient: ['200 g flour'],
  recipeInstructions: 'Mix and fry.',
  author: { '@type': 'Person', name: 'Cook Example', url: 'https://blog.example.com/about' },
  review: [{ reviewBody: 'Lovely!' }],
};
const KEPT = {
  name: 'Pancakes',
  recipeIngredient: ['200 g flour'],
  recipeInstructions: 'Mix and fry.',
};

test('gives the text a person sees, without scripts, styles, comments and tags', () => {
  const page = pageFromHtml(`<!doctype html><html><head><title>
      Crêpes &amp; more</title><style>p { color: red }</style>
      <SCRIPT>if (1 < 2) document.write('<p>no</p>')</SCRIPT ></head>
    <body><!-- <p>not this</p> --><h1>Cr&ecirc;pes</h1>
    <ul><li>&frac12; cup <b>milk</b></li><li>eggs&nbsp;&#40;2&#x29;</li></ul>
    <p>Heat to < 200&deg;C.</p></body></html>`);
  assert.equal(page.title, 'Crêpes & more');
  assert.equal(page.text, 'Cr&ecirc;pes\n½ cup milk\neggs (2)\nHeat to < 200°C.');
});

for (const [where, value] of Object.entries({
  'on its own': RECIPE,
  'in a list': [{ '@type': 'WebSite' }, RECIPE],
  'in a graph': { '@graph': [{ '@type': 'Person' }, RECIPE] },
  'inside a page': { '@type': 'WebPage', mainEntity: RECIPE },
  'with several types': { ...RECIPE, '@type': ['Recipe', 'NewsArticle'] },
})) {
  test(`prefers the page's recipe data ${where}, leaving out the rest`, () => {
    const page = pageFromHtml(`<title>Blog</title>${linked(value)}<p>My life story</p>`);
    assert.deepEqual(JSON.parse(page.text), KEPT);
    assert.deepEqual(
      [page.title, page.author_name, page.author_url],
      ['Blog', 'Cook Example', 'https://blog.example.com/about'],
    );
  });
}

for (const [author, author_name, author_url] of [
  ['Cook Example', 'Cook Example', null],
  [[{ name: 'First' }, { name: 'Second' }], 'First', null],
  [{ name: 'Cook', url: 'javascript:alert(1)' }, 'Cook', null],
  [{ name: 'Cook', url: '/about' }, 'Cook', null],
  [{ '@id': '#someone' }, null, null],
  [undefined, null, null],
] as const) {
  test(`reads the author ${JSON.stringify(author)}`, () => {
    const page = pageFromHtml(linked({ ...RECIPE, author }));
    assert.deepEqual([page.author_name, page.author_url], [author_name, author_url]);
  });
}

for (const [name, block] of Object.entries({
  'is not JSON': '<script type="application/ld+json">{oops</script>',
  'has no recipe': linked({ '@type': 'WebSite' }),
  'has a recipe without ingredients': linked({ '@type': 'Recipe', name: 'Pancakes' }),
})) {
  test(`reads the text when the page's data ${name}`, () => {
    assert.equal(pageFromHtml(`${block}<p>Fry.</p>`).text, 'Fry.');
  });
}

test('the text has a limit, whichever it is', () => {
  const long = 'a'.repeat(40_000);
  assert.equal(pageFromHtml(`<p>${long}</p>`).text.length, 30_000);
  const recipeInstructions = long;
  assert.equal(pageFromHtml(linked({ ...RECIPE, recipeInstructions })).text.length, 30_000);
});

for (const piece of ['<script>', '<', '<!--', '<title>', '<a ', '&', '</', '<svg></svg>', ' \n']) {
  test(
    `a page of nothing but ${JSON.stringify(piece)} is read in good time`,
    { timeout: 5000 },
    () => {
      pageFromHtml(piece.repeat((1024 * 1024) / piece.length));
    },
  );
}
