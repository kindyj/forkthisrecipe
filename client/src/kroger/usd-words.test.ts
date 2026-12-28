import assert from 'node:assert/strict';
import { test } from 'node:test';

import { usdWords } from './usd-words.ts';

test('a price is written in dollars with the number Kroger gave', () => {
  for (const [price_usd, words] of [
    [3, '$3.00'],
    [3.5, '$3.50'],
    [2.29, '$2.29'],
    [1.995, '$1.995'],
    [1234.5, '$1234.50'],
    [0.05, '$0.05'],
  ] as const) {
    assert.equal(usdWords(price_usd), words);
  }
});
