import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createElement, Fragment } from 'react';

import { NewBuildNotice, NO_NEW_BUILD } from '../install/index.ts';
import { DESKTOP_WIDTH, openScreen } from '../testing/index.ts';
import { Beside, Page, Part, Quiet } from './index.ts';

const column = createElement(Part, {
  is_kept_in_view: true,
  children: createElement(Quiet, null, 'Flour'),
});
const page = createElement(Page, {
  title: 'Pancakes',
  children: createElement(Beside, null, column),
});
const screen = createElement(Fragment, null, createElement(NewBuildNotice), page);

test('a column kept in view fits the room below the new-build notice', async () => {
  const new_build = { ...NO_NEW_BUILD, isReady: () => true };
  const { text, measuredAreas, isKeptInViewStyled } = await openScreen(screen, {
    new_build,
    window_width: DESKTOP_WIDTH,
  });
  assert.match(text(), /^A new version is ready\./);
  // The page is what is left of the window below the bar and the notice.
  assert.deepEqual(measuredAreas(), ['Pancakes Flour']);
  assert.ok(isKeptInViewStyled('max-height', 'calc(100cqh - 32px)'));
});

test('a screen with nothing kept in view does not pass as having a kept column styled', async () => {
  const unkept = createElement(Page, { title: 'Pancakes', children: createElement(Quiet, null) });
  const { keptInView, isKeptInViewStyled } = await openScreen(unkept, {
    window_width: DESKTOP_WIDTH,
  });
  assert.deepEqual(keptInView(), []);
  assert.equal(isKeptInViewStyled('max-height', 'calc(100cqh - 32px)'), false);
});
