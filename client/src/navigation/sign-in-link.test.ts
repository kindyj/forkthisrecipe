import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import {
  CheckYourEmailScreen,
  ConfirmEmailScreen,
  ForgotPasswordScreen,
  ResetPasswordScreen,
  SignUpScreen,
} from '../auth/index.ts';
import { noContent, openScreen, smallBrowser } from '../testing/index.ts';

const screens = [
  { name: 'sign-up', screen: SignUpScreen, label: 'I already have an account' },
  { name: 'check-your-email', screen: CheckYourEmailScreen, label: 'Sign in' },
  { name: 'forgot-password', screen: ForgotPasswordScreen, label: 'Sign in' },
  { name: 'confirm-email, once confirmed,', screen: ConfirmEmailScreen, label: 'Sign in' },
  { name: 'reset-password, once changed,', screen: ResetPasswordScreen, label: 'Sign in' },
];

for (const { name, screen, label } of screens) {
  for (const [device, browser, href, is_dismissing] of [
    ['the website', smallBrowser(), '/sign-in', 'false'],
    ['the iPhone', undefined, '/', 'true'],
  ] as const) {
    test(`the ${name} screen of ${device} leads to signing in at ${href}`, async () => {
      const { attributesOf, press, type, hasButton } = await openScreen(createElement(screen), {
        browser,
        fragment: 'token=link-1',
        replies: [noContent()],
      });
      if (hasButton('Confirm my address')) await press('Confirm my address');
      if (hasButton('Change my password')) {
        await type('New password (at least 10 characters)', 'a new password');
        await press('Change my password');
      }
      const link = attributesOf(label);
      assert.equal(link.get('href'), href);
      assert.equal(link.get('data-dismiss-to'), is_dismissing);
    });
  }
}
