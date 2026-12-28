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
  'Public recipe pages',
  'Cookies and storage on your device',
  'How long it is kept',
  'Deleting your account',
  'If you are in the EEA, the UK or Switzerland',
  'Age',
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
    assert.ok(page.includes('Accounts are for people aged 18 or over.'));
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

test('the privacy policy names everything that is collected, and why', () => {
  const phrases = [
    'Your email address, and your password in scrambled form',
    'the number that identifies your Google account, which we store',
    'when each member joined, and the address of each person invited and who invited them',
    'dates and times, your clock’s difference from UTC, verdicts and notes, where you say a recipe is from, and which member',
    'the link, the original’s title, if it has one, its creator’s name and page, the recipe as rewritten by AI, with ingredients and amounts corrected as members reported them, and which member brought it in first',
    'Each mistake reported in a recipe from a link: what was reported, its outcome, when, and which member reported it',
    'For a dish you name or show in a picture: the dish’s name, its maker’s name, and the recipe AI writes for it.',
    'The latest AI check of a version: its summary, its findings and when it was made',
    'Each use of the AI: who, when, what kind, the allowance and model, the amount of text, pictures or video, and any web searches made for it.',
    'The products you choose for a Kroger cart, whether they are for pickup or delivery, and which recipe they are for.',
    'If you look for a Kroger store: the ZIP code you enter and the store you choose, which we pass to Kroger and do not store on our server.',
    'beta testers, which we may add before they sign up',
    'the reason, the time, and an email address if one is given',
    'codes for sign-ins and for the links we email',
    'Your IP address',
    'Google, YouTube and the pages you link to supply the rest',
    'to provide the service, keep it safe, count its costs and credit creators',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'What we collect');
});

test('the privacy policy names everybody who receives something, and what Google keeps', () => {
  const phrases = [
    ...['Google Gemini', 'YouTube API Services', 'Microsoft Azure', 'Cloudflare', 'Resend'],
    'the video link, the text of the web page, or the words and the video file of an Instagram or Facebook post, when you bring in a link or report a mistake in a recipe from one; the text you paste; the name of a dish you type; the pictures you have a recipe read from',
    'To write a recipe for a dish, Google may search the web for it.',
    'Facebook, if you bring in a Facebook link or report a mistake in a recipe from one: the link.',
    'Instagram, if you bring in an Instagram link or report a mistake in a recipe from one: the link.',
    'Kroger: the names of a recipe’s ingredients, as searches, when you open the page for adding them to a Kroger cart, with the Kroger store you chose, if any; the ZIP code you enter to find a store; and the products you choose and whether they are for pickup or delivery, if you go on to add them, which go into your cart under your own Kroger sign-in. That page shows product pictures that your device loads from Kroger, so Kroger receives your IP address and your kind of browser or device, and may set cookies.',
    'a change note, that note and the recipe',
    'when you have a version checked, that version and an earlier one',
    'anything in the text, note or pictures is sent',
    'Google does not use this to improve its products',
    'for up to 55 days to detect abuse, and its staff may look at something that is flagged',
    'It may be held outside the United States',
    'An invitation shows your email address',
    'including your password',
    'It also forwards what you email us to our mailbox',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'Who receives it');
});

test('the privacy policy says what is public', () => {
  const phrases = [
    'a page that anybody can open',
    'the recipe as rewritten by AI, with ingredients and amounts corrected as members reported them',
    'the original’s title, if it has one, its creator’s name and page, and the link itself',
    'does not show who brought it in, or your versions, cookings or notes',
    'A recipe AI writes for a dish you name or show in a picture also gets a page that anybody can open, and is given to others who ask for that dish. It shows the recipe, the dish and its maker.',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'Public recipe pages');
});

test('the privacy policy names the cookies there may be and everything kept on the device', () => {
  const phrases = [
    'We set no cookies of our own. Microsoft Azure and Cloudflare may set cookies',
    ...[
      'the code that keeps you signed in, and after you sign out, until our server confirms it',
      'dark or light',
      'the Kroger store you choose, and your choice of pickup or delivery',
      'the website’s own files',
    ],
    ...['chose to save before signing in', 'three random codes'],
  ];
  assertSays(PRIVACY_POLICY, phrases, 'Cookies and storage on your device');
});

test('the privacy policy says how long things are kept, and what outlives an account', () => {
  const kept = [
    'A sign-up link lasts 24 hours, a password-reset link 1 hour, an invitation 7 days and a sign-in 180 days',
    'public recipe pages (a removed one is hidden, not deleted, except that a removed recipe AI wrote for a dish is deleted and only the dish’s and maker’s names are kept), removal requests',
    'Text you paste, and pictures you have a recipe read from: not stored by us.',
    'Of what you type to name a dish, we store only the dish’s name and its maker’s.',
    'The ZIP code you enter and the Kroger store you choose: not stored on our server.',
    'at Resend: 30 days',
    'The products you choose for a Kroger cart, whether they are for pickup or delivery, and which recipe they are for: until you come back from Kroger, signed in here. Otherwise they expire after 10 minutes, and are cleared by the time the next such request is made.',
    'Backups of everything we store, including what has since been deleted: about 120 days.',
  ];
  assertSays(PRIVACY_POLICY, kept, 'How long it is kept');
  const outliving = [
    'choose “Delete my account”',
    'what you added stays with the household',
    'Records of AI use stay without a link to you. Public recipe pages stay, and so do removal requests',
  ];
  assertSays(PRIVACY_POLICY, outliving, 'Deleting your account');
});

test('the privacy policy gives people in Europe their grounds and rights', () => {
  const phrases = [
    ...[
      'the controller',
      'contract',
      'legitimate interests',
      'in the United States, where it is stored',
    ],
    ...['to access', 'corrected or deleted', 'to restrict', 'a portable form'],
    'You have the right to object to our use of your information based on legitimate interests.',
    'to complain to your data protection authority',
    'publish and credit recipes from links, publish recipes for dishes, and handle removal requests',
  ];
  assertSays(PRIVACY_POLICY, phrases, 'If you are in the EEA, the UK or Switzerland');
});

test('the terms say what may be submitted, and how to send a copyright notice', () => {
  assertSays(TERMS_OF_USE, [
    'publish that recipe with a credit and a link to the original',
    'For a dish you name or show in a picture, you also allow us to have AI write a recipe for it, publish it and give it to others. The public page is ours to run, and may stay if you leave.',
    `use the button on it, or write to ${CONTACT_EMAIL} if it has none.`,
    'you also agree to YouTube’s Terms of Service',
    'only for people in countries where Google offers the Gemini API',
    ...['Digital Millennium Copyright Act', 'under penalty of perjury', 'A counter-notice goes to'],
    'We terminate, in appropriate circumstances, the accounts of people who repeatedly infringe.',
  ]);
});

test('the terms keep what protects the person who runs the site', () => {
  assertSays(TERMS_OF_USE, [
    'at any time and without notice',
    'We may remove any content and close any account at any time.',
    'Check ingredients, allergens, amounts, temperatures and times yourself',
    ...['without warranties of any kind', 'that amount is zero', 'State of Michigan'],
  ]);
});

test('neither page promises anything', () => {
  for (const { words } of PAGES) {
    const page = JSON.stringify(words);
    assert.doesNotMatch(
      page,
      /\b(will|shall|promise|guarantee|we try|within)\b|at least \d+ days/i,
    );
    assert.ok(page.includes('We may change this document at any time.'));
  }
});
