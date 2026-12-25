import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement } from 'react';

import { SignInScreen } from '../auth/index.ts';
import { openScreen } from '../testing/index.ts';
import { TextField } from './index.ts';

test('autofill is off in a field that does not ask for it', async () => {
  const { field } = await openScreen(createElement(TextField, { label: 'Note' }));
  assert.equal(field('Note').autoComplete, 'off');
});

test('autofill is on in the fields for signing in', async () => {
  const { field } = await openScreen(createElement(SignInScreen));
  assert.equal(field('Email address').autoComplete, 'email');
  assert.equal(field('Password').autoComplete, 'current-password');
});
