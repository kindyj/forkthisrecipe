import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement, useState } from 'react';
import { Text } from 'react-native';

import { openScreen, smallBrowser, smallServer } from '../testing/index.ts';
import { ChoiceRow } from './choice-row.tsx';
import { Radio, RadioGroup } from './radio.tsx';
import { ThemeChoice } from './theme-choice.tsx';

async function openAppearance() {
  const screen = createElement(ThemeChoice);
  return openScreen(screen, { server: smallServer(), browser: smallBrowser() });
}

test('Space chooses the focused choice, and does not scroll the page', async () => {
  const { pressKeyOnButton, services } = await openAppearance();
  assert.equal(await pressKeyOnButton('Light', { key: ' ' }), true);
  assert.equal(services.theme_name.get(), 'light');
});

test('a Space that is held down chooses once, and still does not scroll', async () => {
  const { pressKeyOnButton, services } = await openAppearance();
  assert.equal(await pressKeyOnButton('Light', { key: ' ', repeat: true }), true);
  assert.equal(services.theme_name.get(), 'dark');
});

// react-native-web presses a radio on Enter by itself, so a second press must not come from here.
test('Enter is left to the press that the browser’s Enter already makes', async () => {
  const { pressKeyOnButton, services } = await openAppearance();
  assert.equal(await pressKeyOnButton('Light', { key: 'Enter' }), false);
  assert.equal(services.theme_name.get(), 'dark');
});

const SIZES = ['Small', 'Middle', 'Large'].map((label) => ({ value: label, label }));

/** Three choices, and each one that was chosen in turn. */
async function openSizes(first?: string, { is_app = false } = {}) {
  const browser = is_app ? undefined : smallBrowser();
  const chosen: string[] = [];
  function Sizes() {
    const [value, setValue] = useState(first);
    const onChoose = (size: string) => {
      chosen.push(size);
      setValue(size);
    };
    return createElement(ChoiceRow<string>, { label: 'Size', choices: SIZES, value, onChoose });
  }
  const screen = await openScreen(createElement(Sizes), {
    ...{ server: smallServer() },
    ...(browser && { browser }),
  });
  const tabStops = () =>
    screen.radios().flatMap(({ label, is_tab_stop }) => (is_tab_stop ? [label] : []));
  return { ...screen, chosen, tabStops };
}

for (const key of [' ', 'Enter']) {
  test(`a real ${key === ' ' ? 'Space' : key} chooses the focused radio once`, async () => {
    const { focus, sendKey, chosen } = await openSizes('Small');
    focus('Large');
    await sendKey({ key });
    assert.deepEqual(chosen, ['Large']);
  });
}

test('Down and Right choose the next radio, and go round from the last to the first', async () => {
  const { focus, sendKey, chosen, focusedLabel } = await openSizes('Small');
  focus('Small');
  for (const key of ['ArrowDown', 'ArrowRight', 'ArrowDown']) {
    assert.equal(await sendKey({ key }), true, 'the page does not scroll');
    assert.equal(focusedLabel(), chosen.at(-1));
  }
  assert.deepEqual(chosen, ['Middle', 'Large', 'Small']);
});

test('Up and Left choose the radio before, and go round from the first to the last', async () => {
  const { focus, sendKey, chosen, focusedLabel } = await openSizes('Small');
  focus('Small');
  for (const key of ['ArrowUp', 'ArrowLeft', 'ArrowUp']) {
    assert.equal(await sendKey({ key }), true, 'the page does not scroll');
    assert.equal(focusedLabel(), chosen.at(-1));
  }
  assert.deepEqual(chosen, ['Large', 'Middle', 'Small']);
});

test('an arrow held with Alt, Control or Command is left to the browser', async () => {
  const { focus, sendKey, chosen } = await openSizes('Small');
  focus('Small');
  for (const held of ['altKey', 'ctrlKey', 'metaKey']) {
    assert.equal(await sendKey({ key: 'ArrowLeft', [held]: true }), false, held);
  }
  assert.deepEqual(chosen, []);
});

test('Tab stops once in a group: at the chosen radio, wherever it moves', async () => {
  const { focus, sendKey, tabStops } = await openSizes('Middle');
  assert.deepEqual(tabStops(), ['Middle']);
  focus('Middle');
  await sendKey({ key: 'ArrowDown' });
  assert.deepEqual(tabStops(), ['Large']);
});

test('Tab stops at the first radio when none is chosen', async () => {
  const { tabStops } = await openSizes();
  assert.deepEqual(tabStops(), ['Small']);
});

test('in the iPhone app the radios are left as they were, and the arrows do nothing', async () => {
  const { focus, sendKey, chosen, tabStops } = await openSizes('Middle', { is_app: true });
  assert.deepEqual(tabStops(), ['Small', 'Middle', 'Large']);
  focus('Middle');
  assert.equal(await sendKey({ key: 'ArrowDown' }), false);
  assert.deepEqual(chosen, []);
});

test('a child of a group that is no radio is passed over by Tab, and an arrow to it does nothing', async () => {
  const chosen: string[] = [];
  const radio = (label: string) =>
    createElement(
      Radio,
      { key: label, is_chosen: false, onPress: () => void chosen.push(label) },
      createElement(Text, null, label),
    );
  const group = createElement(
    RadioGroup,
    null,
    createElement(Text, { key: 'words' }, 'Sizes'),
    radio('Small'),
  );
  const { focus, sendKey, radios, focusedLabel } = await openScreen(group, {
    ...{ server: smallServer(), browser: smallBrowser() },
  });
  assert.deepEqual(radios(), [{ label: 'Small', is_tab_stop: true, is_chosen: false }]);
  focus('Small');
  await sendKey({ key: 'ArrowDown' });
  assert.equal(focusedLabel(), 'Small');
  assert.deepEqual(chosen, []);
});
