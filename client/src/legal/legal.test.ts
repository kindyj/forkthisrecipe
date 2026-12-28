import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { CONTACT_EMAIL } from './document.ts';
import { LegalLinks, PrivacyScreen, TermsScreen } from './index.ts';
import { PRIVACY_POLICY } from './privacy-text.ts';
import { TERMS_OF_USE } from './terms-text.ts';

// Written out, so that a section dropped from the wording is missed here.
const PRIVACY_HEADINGS = [
  'What we collect',
  'Who receives it',
  'On your device',
  'How long it is kept',
  'Deleting your account',
  'If you are in the EEA, the UK or Switzerland',
  'Changes',
];

const TERMS_HEADINGS = [
  'The service',
  'Who may use it',
  'Acceptable use',
  'What you submit',
  'Copyright',
  'Cooking and food safety',
  'No warranty',
  'Limit of liability',
  'Governing law',
  'Changes',
];

const PAGES = [
  {
    route: 'privacy',
    screen: PrivacyScreen,
    component: 'PrivacyScreen',
    words: PRIVACY_POLICY,
    headings: PRIVACY_HEADINGS,
  },
  {
    route: 'terms',
    screen: TermsScreen,
    component: 'TermsScreen',
    words: TERMS_OF_USE,
    headings: TERMS_HEADINGS,
  },
];

const YOUTUBE_TERMS = 'https://www.youtube.com/t/terms';
const GOOGLE_PRIVACY = 'https://policies.google.com/privacy';

/** An email address, or one of the web addresses with a path that the pages write out. */
const ADDRESS =
  /[\w.]+@[\w.]+\.com|(?:https:\/\/www\.youtube|https:\/\/policies\.google)\.com\/[\w/]+/g;

const DESTINATIONS = new Map([
  [CONTACT_EMAIL, `mailto:${CONTACT_EMAIL}`],
  ...[YOUTUBE_TERMS, GOOGLE_PRIVACY].map((address) => [address, address] as const),
]);

for (const { route, screen, component, words, headings } of PAGES) {
  test(`/${route} links every address it writes out to that address`, () => {
    const page = renderToStaticMarkup(createElement(screen));
    const links = [...page.matchAll(/<a href="([^"]*)"[^>]*>([^<]*)<\/a>/g)];
    const written: string[] = JSON.stringify(words).match(ADDRESS) ?? [];

    assert.ok(written.includes(CONTACT_EMAIL));
    assert.deepEqual(
      links.flatMap(([, href, label = '']) => (label.match(ADDRESS) ? [[label, href]] : [])),
      written.map((address) => [address, DESTINATIONS.get(address)]),
    );
  });

  test(`/${route} shows who runs the site, the effective date and every section`, () => {
    const route_file = readFileSync(new URL(`../app/${route}.tsx`, import.meta.url), 'utf8');
    assert.equal(route_file.trim(), `export { ${component} as default } from '@/legal';`);

    const page = renderToStaticMarkup(createElement(screen));
    assert.ok(page.includes(words.title));
    assert.ok(page.includes('run by Joshua Kindy, an individual in Michigan'));
    assert.ok(page.includes('In effect from December 28, 2026'));
    assert.deepEqual(
      words.sections.map(({ heading }) => heading),
      headings,
    );
    for (const heading of headings) {
      assert.ok(page.includes(`>${heading}<`), `section not shown: ${heading}`);
    }
    assert.equal(CONTACT_EMAIL, 'contact@forkthisrecipe.com');
    assert.ok(page.includes(`mailto:${CONTACT_EMAIL}`));
  });
}

test('the privacy policy links to Google’s own', () => {
  const page = renderToStaticMarkup(createElement(PrivacyScreen));
  assert.ok(page.includes(`href="${GOOGLE_PRIVACY}"`));
});

test('the terms say that using the service is agreeing to them', () => {
  const page = renderToStaticMarkup(createElement(TermsScreen));
  assert.ok(page.includes('By creating an account or using the service you agree to them.'));
});

test('the links at the foot of a screen lead to both pages', () => {
  const links = renderToStaticMarkup(createElement(LegalLinks));
  assert.ok(links.includes('href="/privacy"'));
  assert.ok(links.includes('href="/terms"'));
});

/** Fails for each phrase that a section, or a whole page when no section is named, does not have. */
function assertSays(words: typeof PRIVACY_POLICY, phrases: string[], wanted_heading?: string) {
  const sections = words.sections.filter(
    ({ heading }) => wanted_heading === undefined || heading === wanted_heading,
  );
  const said = JSON.stringify(sections);
  for (const phrase of phrases) assert.ok(said.includes(phrase), `not said: ${phrase}`);
}

test('the privacy policy says what is collected, where it comes from and why', () => {
  const phrases = [
    'Account details: your email address, your password and, if you sign in with Google, your Google account number and whether Google says the address is verified and belongs to a workspace.',
    'Household details: who is in your household, since when, and who is invited and by whom.',
    'What you enter, upload, link to, choose or report, and what AI makes from it.',
    'Records of use:',
    'Technical details: your IP address, your clock’s difference from UTC and your kind of browser or device.',
    'About other people: the name and page of whoever made a recipe you link to or a dish you name, and the email addresses of people invited, chosen as beta testers or asking for a page to be removed.',
    'This comes from you, somebody who gives us your address, your device, Google if you sign in with it, the pages that links lead to, and what Google’s AI finds on the web.',
    'We use it to run the service, keep it safe, count its costs, choose beta testers, publish recipes, credit their makers and handle removal requests.',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'What we collect');
});

test('the privacy policy names everybody who receives something, and what is public', () => {
  const phrases = [
    'Your household: everything saved in it, and its members’ email addresses. Somebody you invite: your email address.',
    'Everybody: a recipe from a link, and one AI writes for a dish, gets a public page with the recipe, corrections reported to it, its maker and any link.',
    ...['its Gemini AI reads and may search the web with', 'what you email us'],
    ...['we use YouTube API Services', 'any ads in it', 'store or read information on your device'],
    'collect information about you over time and across sites',
    'Sites that links lead to, such as YouTube, Facebook and Instagram: the link.',
    'Shops whose page you open here, such as Kroger: the ingredient names, the ZIP code you enter, and the store, products and pickup or delivery you choose',
    'Product pictures load from the shop, which receives your IP address',
    ...['Microsoft Azure', 'Cloudflare', 'Resend', 'Amazon Web Services'],
    'Between them they handle everything you send us, and everything we store or send.',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'Who receives it');
});

test('the privacy policy says what is kept on the device, and that there may be cookies', () => {
  const phrases = [
    'your sign-in, your choices and the website’s own files',
    'Microsoft Azure and Cloudflare may set cookies',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'On your device');
});

test('the privacy policy says how long things are kept, and what outlives an account', () => {
  const kept = [
    'Your account and what your household saves: until deleted.',
    'at most 180 days',
    'Text, pictures and ZIP codes sent only to get an answer: until it is given.',
    'Words of an ingredient searched for at a shop, with nothing saying whose they were: 30 days.',
    'until we delete them',
    'in memory only, until cleared',
    ...['up to 55 days at Google', '30 days at Resend'],
    'Our backups, including of what was deleted: about 120 days.',
  ];
  assertSays(PRIVACY_POLICY, kept, 'How long it is kept');
  const outliving = [
    '“Delete my account” deletes your account',
    'what you added stays with the household, no longer linked to you',
    'Records of AI use stay without a link to you. Public recipe pages and removal requests stay.',
  ];
  assertSays(PRIVACY_POLICY, outliving, 'Deleting your account');
});

test('the privacy policy gives people in Europe their grounds and rights', () => {
  const phrases = [
    ...['the controller', 'contract', 'legitimate interests', 'stored in the United States'],
    ...['request access', 'correction or deletion', 'a limit on its use', 'a portable copy'],
    'to complain to your data protection authority and, in the UK, to us',
  ];
  const heading = 'If you are in the EEA, the UK or Switzerland';
  assertSays(PRIVACY_POLICY, phrases, heading);
  // The right to object has to stand apart from everything else.
  const europe = PRIVACY_POLICY.sections.find((section) => section.heading === heading);
  const objecting =
    'You have the right to object to our use of your information based on legitimate interests.';
  assert.ok(europe?.paragraphs.includes(objecting));
});

test('the terms say who may use the site, what may be submitted, and where a copyright notice goes', () => {
  assertSays(TERMS_OF_USE, [
    'Accounts are for people aged 18 or over.',
    'only for people in countries where Google offers the Gemini API',
    'you also allow us to have AI write a recipe, publish it and give it to others',
    'you also agree to be bound by YouTube’s Terms of Service',
    `Digital Millennium Copyright Act go to ${CONTACT_EMAIL}`,
    'We terminate, in appropriate circumstances, the accounts of repeat infringers.',
  ]);
});

test('the terms name the designated agent for notices, with the contact address', () => {
  const copyright = TERMS_OF_USE.sections.find(({ heading }) => heading === 'Copyright');
  const agent_line = copyright?.paragraphs.find((words) =>
    words.startsWith('Our designated agent for notices of claimed infringement:'),
  );
  assert.ok(agent_line?.includes(CONTACT_EMAIL));
});

test('the terms keep what protects the person who runs the site', () => {
  assertSays(TERMS_OF_USE, [
    'at any time and without notice',
    'We may remove any content and close any account at any time.',
    'Check ingredients, allergens, amounts, temperatures and times yourself',
    'Nothing here is medical or dietary advice.',
    ...['without warranties of any kind', 'limited to the amount you paid us', 'State of Michigan'],
  ]);
});

test('neither page promises anything', () => {
  for (const { words } of PAGES) {
    const page = JSON.stringify(words);
    assert.doesNotMatch(
      page,
      /\b(will|shall|promise|guarantee|we try|within)\b|at least \d+ days/i,
    );
    assert.match(
      page,
      /We may change (this policy|these terms) at any time\. The date at the top shows the latest version\./,
    );
  }
});
