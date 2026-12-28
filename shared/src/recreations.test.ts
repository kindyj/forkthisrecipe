import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_DISH_TEXT_LENGTH, recreateDishRequestSchema } from './index.ts';

const ID = '00000000-0000-4000-8000-000000000001';
const parse = (dish_text: string) => recreateDishRequestSchema.safeParse({ id: ID, dish_text });

test('a dish is named in one short line', () => {
  assert.equal(
    parse('  Example Diner’s big sandwich ').data?.dish_text,
    'Example Diner’s big sandwich',
  );
  assert.equal(parse('麻婆豆腐').success, true);
  assert.equal(parse('a'.repeat(MAX_DISH_TEXT_LENGTH)).success, true);
  for (const refused of [
    '',
    'a',
    '12345',
    '?!',
    'a'.repeat(MAX_DISH_TEXT_LENGTH + 1),
    'Soup\nMix and boil.',
    'Soup\u2028Mix and boil.',
    'Soup\u0000',
  ]) {
    assert.equal(parse(refused).success, false, JSON.stringify(refused));
  }
});
