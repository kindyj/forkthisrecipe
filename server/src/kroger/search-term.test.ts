import assert from 'node:assert/strict';
import { test } from 'node:test';

import { searchTerms } from './search-term.ts';

/** Each name, and the terms it is looked for by, one after the other. */
function assertTerms(cases: Record<string, string[]>) {
  for (const [name, terms] of Object.entries(cases)) assert.deepEqual(searchTerms(name), terms);
}

test('a name loses words from the front, down to its last three and then its last two', () => {
  assertTerms({
    'crispy puffed rice cereal': ['crispy puffed rice cereal', 'puffed rice cereal', 'rice cereal'],
    '  puffed  rice\tcereal ': ['puffed rice cereal', 'rice cereal'],
  });
});

test('a longer name goes to its last three words at once', () => {
  assertTerms({
    'organic extra crispy puffed rice cereal': [
      'organic extra crispy puffed rice cereal',
      'puffed rice cereal',
      'rice cereal',
    ],
    'freshly grated sharp cheddar cheese': [
      'freshly grated sharp cheddar cheese',
      'sharp cheddar cheese',
      'cheddar cheese',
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
      'six seven eight',
      'seven eight',
    ],
    'one two three four five six seven eight nine ten': [
      'one two three four five six seven eight',
      'eight nine ten',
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

test('a shorter term that starts with a joining word or a mark is passed over', () => {
  assertTerms({
    'cream of tartar': ['cream of tartar'],
    'salt And pepper': ['salt And pepper'],
    'oil for frying': ['oil for frying'],
    'flour - sifted': ['flour - sifted'],
    'butter for the pan': ['butter for the pan'],
    'juice of the ripe lemon': ['juice of the ripe lemon', 'ripe lemon'],
    'fresh leaves of thyme': ['fresh leaves of thyme', 'leaves of thyme'],
    // Only the whole word joins, and a number is no mark.
    'cold oregano leaves': ['cold oregano leaves', 'oregano leaves'],
    'carton ½ cream': ['carton ½ cream', '½ cream'],
    // The whole name is looked for whatever it starts with.
    'the good flour': ['the good flour', 'good flour'],
  });
});

test('"to" and "from" are joining words', () => {
  assertTerms({
    'salt to taste': ['salt to taste'],
    'leaves picked from fresh thyme': ['leaves picked from fresh thyme', 'fresh thyme'],
    // Only the whole word joins.
    'ripe tomato paste': ['ripe tomato paste', 'tomato paste'],
  });
});

test('a quotation mark before a word is not the kind of mark that passes a term over', () => {
  assertTerms({
    'fresh "00" flour': ['fresh "00" flour', '"00" flour'],
    'good “strong” flour': ['good “strong” flour', '“strong” flour'],
    "good 'strong' flour": ["good 'strong' flour", "'strong' flour"],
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
    'c d b': ['c d b', 'd b'],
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
