import assert from 'node:assert/strict';
import { test } from 'node:test';

import { searchTerms } from './search-term.ts';

/** Each name, and the terms it is looked for by, one after the other. */
function assertTerms(cases: Record<string, string[]>) {
  for (const [name, terms] of Object.entries(cases)) assert.deepEqual(searchTerms(name), terms);
}

test('a name loses words from the front, and keeps its last two', () => {
  assertTerms({
    'crispy puffed rice cereal': ['crispy puffed rice cereal', 'puffed rice cereal', 'rice cereal'],
    '  puffed  rice\tcereal ': ['puffed rice cereal', 'rice cereal'],
  });
});

test('a longer name still comes down to its last two words in two steps', () => {
  assertTerms({
    'organic extra crispy puffed rice cereal': [
      'organic extra crispy puffed rice cereal',
      'extra crispy puffed rice cereal',
      'rice cereal',
    ],
  });
});

test('a name of one word or two is looked for once', () => {
  assertTerms({ flour: ['flour'], 'moon dust': ['moon dust'] });
});

test('a name past eight words is cut to eight, and then shortened from its own end', () => {
  assertTerms({
    'one two three four five six seven eight': [
      'one two three four five six seven eight',
      'two three four five six seven eight',
      'seven eight',
    ],
    'one two three four five six seven eight nine ten': [
      'one two three four five six seven eight',
      'four five six seven eight nine ten',
      'nine ten',
    ],
  });
});

test('fewer words are taken from outside a parenthesis and before a comma', () => {
  assertTerms({
    'puffed rice cereal (such as Crispies)': [
      'puffed rice cereal (such as Crispies)',
      'puffed rice cereal',
      'rice cereal',
    ],
    '(optional) fresh thyme': ['(optional) fresh thyme', 'fresh thyme'],
    'thyme leaves (fresh': ['thyme leaves (fresh', 'thyme leaves'],
    'fresh basil, finely chopped': ['fresh basil, finely chopped', 'fresh basil'],
    'low fat 2,5% milk': ['low fat 2,5% milk', 'fat 2,5% milk', '2,5% milk'],
  });
});

test('a name that is one word before its comma or parenthesis is looked for once', () => {
  assertTerms({
    'onion, finely chopped': ['onion, finely chopped'],
    'eggs (at room temperature)': ['eggs (at room temperature)'],
    '(see the note)': ['(see the note)'],
  });
});

test('no term is shorter than the three characters Kroger takes', () => {
  assertTerms({
    '': [],
    ox: [],
    '\u{1F9C0}\u{1F9C0}': [],
    'a b': ['a b'],
    'c a b': ['c a b', 'a b'],
  });
});

test('a name in another script is shortened the same way where it has spaces', () => {
  assertTerms({
    'свежий молотый чёрный перец': [
      'свежий молотый чёрный перец',
      'молотый чёрный перец',
      'чёрный перец',
    ],
    // Its spaces, comma and parentheses are wide ones.
    '有機 無塩 バター（冷たい）': ['有機 無塩 バター（冷たい）', '有機 無塩 バター', '無塩 バター'],
    '無塩　バター、角切り': ['無塩 バター、角切り', '無塩 バター'],
    無塩発酵バター: ['無塩発酵バター'],
    米粉: [],
  });
});
