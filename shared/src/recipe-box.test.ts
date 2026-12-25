import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  editCookingRequestSchema,
  logCookingRequestSchema,
  pasteRecipeRequestSchema,
  recipeContentSchema,
  removalRequestSchema,
} from './index.ts';

const TOAST = { title: 'Toast', ingredients: [{ name: 'bread' }], steps: ['Toast the bread.'] };
const ID = '00000000-0000-4000-8000-000000000001';
const COOKING = {
  id: ID,
  version_id: ID,
  cooked_at_ms: 0,
  utc_offset_mins: -300,
  verdict: 'fine',
};

test('what a recipe leaves out comes back as null, and parsing it again changes nothing', () => {
  const content = recipeContentSchema.parse({ ...TOAST, description: '  ' });
  assert.deepEqual(content, {
    title: 'Toast',
    description: null,
    servings_text: null,
    prep_mins: null,
    cook_mins: null,
    ingredients: [{ quantity_text: '', name: 'bread', note: null }],
    steps: ['Toast the bread.'],
    notes: null,
  });
  assert.deepEqual(recipeContentSchema.parse(content), content);
});

const long = (length: number) => 'a'.repeat(length);
const REFUSED_CONTENTS: Record<string, object> = {
  'a blank title': { title: ' ' },
  'a long title': { title: long(201) },
  'a long description': { description: long(1001) },
  'long servings': { servings_text: long(101) },
  'part of a minute': { prep_mins: 1.5 },
  'less than no time': { cook_mins: -1 },
  'no ingredients': { ingredients: [] },
  'too many ingredients': { ingredients: Array(201).fill({ name: 'salt' }) },
  'an ingredient without a name': { ingredients: [{ quantity_text: '1', name: '' }] },
  'a long quantity': { ingredients: [{ quantity_text: long(101), name: 'salt' }] },
  'a long ingredient note': { ingredients: [{ name: 'salt', note: long(301) }] },
  'no steps': { steps: [] },
  'too many steps': { steps: Array(201).fill('Stir.') },
  'a long step': { steps: [long(2001)] },
  'long notes': { notes: long(2001) },
};

for (const [name, fields] of Object.entries(REFUSED_CONTENTS)) {
  test(`a recipe with ${name} is refused`, () => {
    assert.equal(recipeContentSchema.safeParse({ ...TOAST, ...fields }).success, false);
  });
}

test('a cooking needs no notes, and a blank one is none', () => {
  const { change_note, next_time_note } = logCookingRequestSchema.parse({
    ...COOKING,
    change_note: ' ',
  });
  assert.deepEqual([change_note, next_time_note], [null, null]);
});

for (const fields of [
  { change_note: long(2001) },
  { next_time_note: long(2001) },
  { verdict: 'great' },
  { utc_offset_mins: 841 },
  { cooked_at_ms: 9e15 },
]) {
  test(`a cooking with ${Object.keys(fields)} out of bounds is refused`, () => {
    assert.equal(logCookingRequestSchema.safeParse({ ...COOKING, ...fields }).success, false);
  });
}

test('an edit tells a note that is left out from one that is removed', () => {
  assert.deepEqual(editCookingRequestSchema.parse({}), {});
  assert.deepEqual(editCookingRequestSchema.parse({ change_note: '' }), { change_note: null });
  assert.deepEqual(editCookingRequestSchema.parse({ change_note: null }), { change_note: null });
});

test('pasted text has a limit', () => {
  assert.ok(pasteRecipeRequestSchema.safeParse({ id: ID, text: long(30_000) }).success);
  assert.ok(!pasteRecipeRequestSchema.safeParse({ id: ID, text: long(30_001) }).success);
});

test('a removal request needs no email address, but not a wrong one', () => {
  const asked = { address: 'https://example.com/', reason: 'It is mine.' };
  assert.equal(removalRequestSchema.parse(asked).contact_email, null);
  assert.ok(!removalRequestSchema.safeParse({ ...asked, contact_email: 'nobody' }).success);
});
