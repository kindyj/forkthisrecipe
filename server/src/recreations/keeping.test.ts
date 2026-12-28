import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { NamedDish } from '@forkthisrecipe/shared';

import { migrate } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';
import { PANCAKES } from '../testing/recipe-ports.ts';
import { findRecreationOf, keepRecreation } from './recreations.ts';

const of = (dish_name: string): NamedDish => ({ maker_name: 'Example Diner', dish_name });

function start() {
  const database = openSqliteDatabase(':memory:');
  migrate(database);
  const keep = (dish: NamedDish, asked_dish = dish) =>
    keepRecreation(database, { dish, asked_dish, content: PANCAKES, now_ms: 1 }).recreation_id;
  const find = (dish: NamedDish) => findRecreationOf(database, dish)?.recreation_id;
  return { database, keep, find };
}

test('of two dishes asked for by one name at the same moment, the first keeps the name', () => {
  const { keep, find } = start();
  const first = keep(of('Big One'), of('Large One'));
  const second = keep(of('Bigger One'), of('Large One'));
  assert.notEqual(second, first);
  assert.equal(find(of('Large One')), first);
  assert.equal(find(of('Bigger One')), second);
});

test('a dish asked for by the proper name of another does not take it', () => {
  const { keep, find } = start();
  const first = keep(of('Big One'));
  keep(of('Bigger One'), of('Big One'));
  assert.equal(find(of('Big One')), first);
});

test('a name that another was asked for by is a dish’s own once it is its proper name', () => {
  const { keep, find } = start();
  keep(of('Big One'), of('Large One'));
  const large_one = keep(of('Large One'), of('The Largest'));
  assert.equal(find(of('Large One')), large_one);
  assert.equal(keep(of('Large One')), large_one);
});

test('a recreation is kept with its names or not at all', () => {
  const { database, keep } = start();
  const { run } = database;
  for (const failing of ['INSERT INTO recreation_names', 'VALUES (?, ?, 0)']) {
    database.run = (sql, ...values) => {
      if (sql.includes(failing)) throw new Error('the disk is full');
      return run(sql, ...values);
    };
    assert.throws(() => keep(of('Big One'), of('Large One')), /the disk is full/);
    database.run = run;
    assert.deepEqual(database.all('SELECT id FROM recreations'), []);
    assert.deepEqual(database.all('SELECT name_key FROM recreation_names'), []);
  }
});
