import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { AVAILABILITY_NOTICE, CONTACT_EMAIL, EFFECTIVE_DATE, WAYS_TO_SIGN_IN } from './document.ts';
import { LegalLinks, PrivacyScreen, TermsScreen } from './index.ts';
import { PRIVACY_POLICY } from './privacy-text.ts';
import { TERMS_OF_USE } from './terms-text.ts';

// Written out, so that a section dropped from the wording is missed here.
const PRIVACY_HEADINGS = [
  'The short version',
  'Who runs Fork This Recipe',
  'What is stored',
  'Recipes read by AI',
  'Public recipe pages',
  'Signing in with Google',
  'People you invite',
  'On your device',
  'Cookies, ads and tracking',
  'What the person running it can read',
  'Companies that help run the service',
  'If you are outside the United States',
  'If you are in the EEA, the UK or Switzerland',
  'How long we keep things',
  'Deleting your account',
  'Copies, corrections and deletion',
  'If the service ends',
  'Legal demands and security',
  'Children',
  'Changes to this policy',
  'Contact',
];

const TERMS_HEADINGS = [
  'The service',
  'Who may use it',
  'Acceptable use',
  'Cooking and food safety',
  'What you save and privacy',
  'Links and public pages',
  'Copyright',
  'Ending your use',
  'The source code',
  'No warranty',
  'Limit of liability',
  'Governing law',
  'Changes to these terms',
  'Contact',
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
  /[\w.]+@[\w.]+\.com|(?:forkthisrecipe|github|https:\/\/www\.youtube|https:\/\/policies\.google)\.com\/[\w/]+/g;

const DESTINATIONS = new Map([
  [CONTACT_EMAIL, `mailto:${CONTACT_EMAIL}`],
  ['forkthisrecipe.com/privacy', '/privacy'],
  ['github.com/kindyj/forkthisrecipe', 'https://github.com/kindyj/forkthisrecipe'],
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

  test(`/${route} shows the notice, the effective date and every section`, () => {
    const route_file = readFileSync(new URL(`../app/${route}.tsx`, import.meta.url), 'utf8');
    assert.equal(route_file.trim(), `export { ${component} as default } from '@/legal';`);

    const page = renderToStaticMarkup(createElement(screen));
    assert.ok(page.includes(words.title));
    assert.ok(page.includes(AVAILABILITY_NOTICE));
    assert.match(AVAILABILITY_NOTICE, /^You can create an account on the website/);
    assert.ok(page.includes('run by Joshua Kindy, an individual in Michigan'));
    assert.ok(page.includes(WAYS_TO_SIGN_IN));
    assert.ok(page.includes('You must be at least 18 to have an account.'));
    assert.ok(page.includes(`In effect from ${EFFECTIVE_DATE}`));
    assert.deepEqual(
      words.sections.map(({ heading }) => heading),
      headings,
    );
    for (const heading of headings) {
      assert.ok(page.includes(`>${heading}<`), `section not shown: ${heading}`);
    }
    assert.equal(CONTACT_EMAIL, 'joshkindy@gmail.com');
    assert.ok(page.includes(`mailto:${CONTACT_EMAIL}`));
  });
}

test('the links at the foot of a screen lead to both pages', () => {
  const links = renderToStaticMarkup(createElement(LegalLinks));
  assert.ok(links.includes('href="/privacy"'));
  assert.ok(links.includes('href="/terms"'));
});

/** The words of one section of the privacy policy, in lower case. */
function privacySection(wanted_heading: string): string {
  const section = PRIVACY_POLICY.sections.find(({ heading }) => heading === wanted_heading);
  return JSON.stringify(section).toLowerCase();
}

test('the privacy policy names everything that is stored', () => {
  const stored = PRIVACY_POLICY.sections.find(({ heading }) => heading === 'What is stored');
  const list = stored?.bullets?.join(' ').toLowerCase() ?? '';
  const fields = [
    'email address',
    'password, if you have one, scrambled one way, so that we cannot read it',
    'the number google uses to identify your google account',
    'when it was created',
    'when each member joined',
    'email address of each person you invite, and that you invited them',
    'scrambled code that keeps you signed in',
    'confirmation, password-reset and invitation links',
    'every version of each, when it was made, how, and which member made it',
    'the date and time, how far your device’s clock was from utc',
    'as rewritten by ai, when we read the original, and which member brought it in first',
    'what kind of use it was, when, which allowance and ai model it was',
    'counted in tokens. it does not hold the text itself',
    'a beta tester: your email address and when we added it',
    'your reason, your email address if you give one, and when you asked',
  ];
  for (const field of fields) assert.ok(list.includes(field), `not named: ${field}`);
  assert.match(
    stored?.closing?.join(' ') ?? '',
    /not stored by us, but Google keeps it for up to 55 days/,
  );
});

test('the privacy policy names everything kept on the device', () => {
  const words = privacySection('On your device');
  const kept = [
    'the code that keeps you signed in',
    'if you sign out without a connection',
    'between dark and light',
    'the website’s own files (its pages, code and pictures), kept by your browser',
    'they hold nothing you saved',
    'which recipe it was, until you have signed in and are taken back to it',
    'three random codes, kept in that browser tab only. they are removed when google sends you back to finish signing in, or when you close the tab.',
    'does not keep what your household saves for use without a connection',
  ];
  for (const field of kept) assert.ok(words.includes(field), `not named: ${field}`);
});

test('the privacy policy says what Google is asked for and what it learns', () => {
  const words = privacySection('Signing in with Google');
  const said = [
    'only for your email address and the number that identifies your google account',
    'we store both',
    'google learns that you are signing in to fork this recipe, even if you do not finish',
    'whether it has verified that address and whether it belongs to a work or school account. we use that to sign you in and do not keep it',
    'the two are joined: your old password stops working, every device that was signed in is signed out, and we email you',
    'doing that removes the google link until you next sign in with google, which ends that password again',
    'only for gmail addresses and for google work or school addresses',
    'if your account has a password and any other kind of address, you cannot open it with google: sign in with your password',
    'signing in does not send google anything you save here',
  ];
  for (const phrase of said) assert.ok(words.includes(phrase), `not said: ${phrase}`);
  assert.ok(privacySection('Deleting your account').includes('google account number'));
  const companies = privacySection('Companies that help run the service');
  assert.ok(
    companies.includes('your email address and the number that identifies your google account'),
  );
});

test('the privacy policy says what an AI provider is sent, and names it', () => {
  const words = privacySection('Recipes read by AI');
  const said = [
    'google gemini',
    'the link of a video, or the text of the web page the link leads to',
    'when you paste text, gemini is sent that text',
    'your change note and the recipe it changes',
    'as part of saving it',
    'does not use what we send to improve its products',
    'for up to 55 days to detect abuse, and its staff may look at something that is flagged',
    'may be held outside the united states',
    'we do not add your name or email address, but anything you write in the text or the note is sent',
  ];
  for (const phrase of said) assert.ok(words.includes(phrase), `not said: ${phrase}`);
});

test('the privacy policy says what is public, and what the video player tells YouTube', () => {
  const words = privacySection('Public recipe pages');
  const said = [
    'a page that anybody can open',
    'does not show who brought it in, your versions, your cookings or your notes',
    'the recipe as rewritten by ai',
    'do not bring in an unlisted video or a link that contains a private code',
    'when we read the original can be seen too',
    'hidden at once, and we keep a hidden copy so that the same link cannot be brought in again',
    'to have that copy deleted',
    'we use youtube api services',
    'households that saved the recipe keep their copy',
    'nothing is loaded from youtube until you press the button',
  ];
  for (const phrase of said) assert.ok(words.includes(phrase), `not said: ${phrase}`);
});

test('the privacy policy says what outlives an account', () => {
  const words = privacySection('Deleting your account');
  const said = [
    'the record of each time you used the ai stays too, without its link to you',
    'your address is taken off that list',
    'can remain in the host’s backups for up to 30 days',
    'a public recipe page, and a request to remove one, are not part of your account and stay',
  ];
  for (const phrase of said) assert.ok(words.includes(phrase), `not said: ${phrase}`);
});

test('neither page says that recipes are still to come', () => {
  for (const { words } of PAGES) {
    assert.doesNotMatch(JSON.stringify(words), /not built yet|when the app can|photos/i);
  }
});

test('both pages say when an account’s password may still be asked for', () => {
  assert.match(WAYS_TO_SIGN_IN, /you may be able to use your Google account instead/);
  assert.match(WAYS_TO_SIGN_IN, /already has an account here, we may ask for its password/);
});

test('the terms ask for a password and a Google account to be kept safe', () => {
  const words = JSON.stringify(TERMS_OF_USE);
  assert.ok(words.includes('Keep your password private. If you sign in with Google, keep'));
  assert.ok(words.includes('someone else is using your Fork This Recipe account'));
});

test('both pages say when what a sole member saved is deleted', () => {
  const [saved] = TERMS_OF_USE.sections.filter(
    ({ heading }) => heading === 'What you save and privacy',
  );
  for (const words of [JSON.stringify(saved), privacySection('Deleting your account')]) {
    assert.match(words, /join another household/);
    assert.match(words, /asks you to confirm/);
  }
});

test('the privacy policy says once where to ask for a copy', () => {
  const words = privacySection('Copies, corrections and deletion');
  assert.equal(words.split(CONTACT_EMAIL).length - 1, 1);
});

test('the privacy policy says how long things are kept', () => {
  const words = privacySection('How long we keep things');
  const said = [
    'a sign-up link works for 24 hours, a password-reset link for 1 hour, an invitation for 7 days and a sign-in for 180 days',
    'cleared when the next of the same kind is made',
    'google gemini keeps what it is sent and what it answers for up to 55 days',
    'kept for 30 days',
  ];
  for (const phrase of said) assert.ok(words.includes(phrase), `not said: ${phrase}`);
});

test('the privacy policy claims no absence of cookies, and names whose there may be', () => {
  const words = privacySection('Cookies, ads and tracking');
  assert.doesNotMatch(words, /we do not use cookies/);
  for (const phrase of [
    'we set no cookies of our own, and none for advertising or tracking',
    'microsoft azure, and cloudflare may set cookies that are needed to deliver the site',
    'reports of failed connections',
    'do not track signal',
  ]) {
    assert.ok(words.includes(phrase), `not said: ${phrase}`);
  }
});

test('the privacy policy gives people in Europe their grounds and rights', () => {
  const words = privacySection('If you are in the EEA, the UK or Switzerland');
  for (const phrase of [
    ...['contract', 'legitimate interests', 'portable copy', 'to object'],
    ...['within one month', 'data protection authority', 'stored in the united states'],
  ]) {
    assert.ok(words.includes(phrase), `not said: ${phrase}`);
  }
});

test('the terms say what may be brought in and how to send a copyright notice', () => {
  const words = JSON.stringify(TERMS_OF_USE);
  for (const phrase of [
    'You may bring in a link to a public video or page that somebody else made.',
    'publish that recipe with a credit and a link to the original',
    'Digital Millennium Copyright Act',
    'under penalty of perjury',
    'counter-notice',
    'We close the accounts of people who repeatedly infringe.',
    'you also agree to YouTube’s Terms of Service',
    'only for people in countries where Google offers the Gemini API',
  ]) {
    assert.ok(words.includes(phrase), `not said: ${phrase}`);
  }
  assert.doesNotMatch(words, /no right to share|belongs to a child|designated agent/);
});

test('both pages say that a change that matters is mailed, and how to leave a household', () => {
  for (const { words } of PAGES) {
    const page = JSON.stringify(words);
    assert.ok(page.includes('we email account holders at least 14 days before it takes effect'));
    assert.ok(page.includes('have no button yet. Write to us and we will do it.'));
  }
});
