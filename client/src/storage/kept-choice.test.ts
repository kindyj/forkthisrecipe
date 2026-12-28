import assert from 'node:assert/strict';
import { test } from 'node:test';

import { memoryStorage } from '../testing/index.ts';
import { createKeptChoice } from './index.ts';

const readLayout = (text: string) => (text === 'list' || text === 'grid' ? text : undefined);
const choiceIn = (storage = memoryStorage()) =>
  createKeptChoice({ storage, key: 'choice', first_value: 'list', read: readLayout });

test('the first value holds until another is chosen, and the choice is kept', async () => {
  const storage = memoryStorage();
  const choice = choiceIn(storage);
  await choice.load();
  assert.equal(choice.get(), 'list');
  await choice.choose('grid');
  assert.equal(choice.get(), 'grid');

  const after_restart = choiceIn(storage);
  await after_restart.load();
  assert.equal(after_restart.get(), 'grid');
});

test('a kept text that is no longer a choice is passed over', async () => {
  const choice = choiceIn(memoryStorage(new Map([['choice', 'heap']])));
  await choice.load();
  assert.equal(choice.get(), 'list');
});

test('a storage that fails still lets the app open, and the choice hold until it closes', async () => {
  const refuse = () => Promise.reject(new Error('The storage is full.'));
  const choice = choiceIn({ read: refuse, write: refuse, remove: refuse });
  await choice.load();
  assert.equal(choice.get(), 'list');
  await choice.choose('grid');
  assert.equal(choice.get(), 'grid');
});

test('a choice forgotten is off the device, and the first value holds', async () => {
  const kept = new Map<string, string>();
  const choice = choiceIn(memoryStorage(kept));
  await choice.choose('grid');
  let changes = 0;
  choice.subscribe(() => (changes += 1));
  await choice.forget();
  assert.deepEqual([choice.get(), kept.size, changes], ['list', 0, 1]);

  const refuse = () => Promise.reject(new Error('The storage is refused.'));
  const unkept = choiceIn({ read: refuse, write: refuse, remove: refuse });
  await unkept.choose('grid');
  await unkept.forget();
  assert.equal(unkept.get(), 'list');
});

test('those who asked hear of a change until they stop listening', async () => {
  const choice = choiceIn();
  let changes = 0;
  const stopListening = choice.subscribe(() => (changes += 1));
  await choice.choose('grid');
  stopListening();
  await choice.choose('list');
  assert.equal(changes, 1);
});
