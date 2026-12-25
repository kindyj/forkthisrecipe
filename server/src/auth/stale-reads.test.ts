import assert from 'node:assert/strict';
import { test } from 'node:test';

import { migrate } from '../migrations.ts';
import { openSqliteDatabase } from '../ports/sqlite-database.ts';
import { createMember } from './members.ts';
import { startSessionIfUnchanged } from './sessions.ts';

function databaseWithAda() {
  const database = openSqliteDatabase(':memory:');
  migrate(database);
  const ada = createMember(database, {
    email: 'ada@example.test',
    password_hash: 'checked',
    now_ms: 1,
  });
  return { database, checked: { member_id: ada.id, password_hash: 'checked', now_ms: 2 } };
}

test('a session starts while the password is the one that was checked', () => {
  const { database, checked } = databaseWithAda();
  assert.ok(startSessionIfUnchanged(database, checked));
  assert.equal(database.all('SELECT * FROM sessions').length, 1);
});

test('no session starts when the password changed or the member went during the check', () => {
  const { database, checked } = databaseWithAda();
  database.run("UPDATE members SET password_hash = 'changed'");
  assert.equal(startSessionIfUnchanged(database, checked), undefined);
  database.run('DELETE FROM members');
  assert.equal(startSessionIfUnchanged(database, checked), undefined);
});
