import type { DatabaseSync, StatementSync } from 'node:sqlite';

import type { Row, SqlValue } from './postgres/database.ts';

/** A value's place in a statement, as SQLite reads it. */
const VALUE_NAME = /[$:@#?](?:[\w$\u0080-\uffff]|::)*/y;
/** What SQLite's expanded text has in the place of a value that was not given yet. */
const NOT_GIVEN = 'NULL';

/** One statement with its values named `$1`, `$2`, answered as the PostgreSQL layer answers it. */
export function getRow(connection: DatabaseSync, sql: string, values: SqlValue[]) {
  const row = prepare(connection, sql, values).get(byName(values));
  return row && readRow(row);
}

export function allRows(connection: DatabaseSync, sql: string, values: SqlValue[]) {
  return prepare(connection, sql, values).all(byName(values)).map(readRow);
}

export function changeRows(connection: DatabaseSync, sql: string, values: SqlValue[]) {
  const statement = prepare(connection, sql, values);
  const earlier_changes = countAllChanges(connection);
  const { changes } = statement.run(byName(values));
  // After a statement that is no write, as CREATE TABLE, SQLite still gives the last write's number.
  const has_changed = countAllChanges(connection) !== earlier_changes;
  return { changed_rows: has_changed ? Number(changes) : 0 };
}

/**
 * Runs each statement of a text, and refuses one that names a value: SQLite would put NULL there.
 * One at a time, because a statement can need what the one before it made. So the caller has a
 * transaction open, which keeps nothing of a text that is refused partway.
 */
export function execStatements(connection: DatabaseSync, sql: string): void {
  for (let rest = sql; rest;) {
    const statement = prepareNext(connection, rest);
    // Nothing is left but space, comments and semicolons.
    if (!statement) return;
    const [name] = findValueNames(statement);
    if (name) throw new Error(`\`exec\` takes no values, and this text names ${name}.`);
    statement.setReadBigInts(true);
    statement.all();
    rest = rest.slice(statement.sourceSQL.length);
  }
}

/**
 * The first statement of a text, or undefined where it holds none. Node 26 refuses to prepare such a
 * text. Node 22 gives a statement that refuses to say anything about itself.
 */
function prepareNext(connection: DatabaseSync, sql: string): StatementSync | undefined {
  const statement = unlessRefused('ERR_INVALID_ARG_VALUE', () => connection.prepare(sql));
  const source = unlessRefused('ERR_INVALID_STATE', () => statement?.sourceSQL);
  return source ? statement : undefined;
}

/** What `ask` gives, or undefined where `node:sqlite` refuses it with this code. */
function unlessRefused<Answer>(code: string, ask: () => Answer): Answer | undefined {
  try {
    return ask();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === code) return undefined;
    throw error;
  }
}

/**
 * Has SQLite refuse whatever `read` would write. It checks where a statement is about to write, so
 * it does not matter how the statement is worded.
 */
export function readOnly<T>(connection: DatabaseSync, read: () => T): T {
  connection.exec('PRAGMA query_only = ON');
  try {
    const answer = read();
    if (isInTransaction(connection)) {
      connection.exec('ROLLBACK');
      throw new Error('Begin a transaction with `transaction`, not with a statement.');
    }
    return answer;
  } finally {
    connection.exec('PRAGMA query_only = OFF');
  }
}

/**
 * Whether a transaction is open, which is when SQLite refuses to begin one. `isTransaction` says so
 * too, but it came in Node 22.16, and package.json allows older ones.
 */
export function isInTransaction(connection: DatabaseSync): boolean {
  try {
    connection.exec('BEGIN');
  } catch {
    return true;
  }
  connection.exec('ROLLBACK');
  return false;
}

/** Refuses what PostgreSQL does and `node:sqlite` lets pass: a second statement, a missing value. */
function prepare(connection: DatabaseSync, sql: string, values: SqlValue[]): StatementSync {
  const statement = connection.prepare(sql);
  if (/\S/.test(sql.slice(statement.sourceSQL.length))) {
    throw new Error('This text holds more than one statement. Use `exec` for several.');
  }
  const names = findValueNames(statement);
  // `node:sqlite` refuses a wrong name too. Checked here for the message, which says what to give.
  if (names.size !== values.length || values.some((_value, index) => !names.has(nameOf(index)))) {
    const wanted = [...names].join(', ') || 'none';
    throw new Error(`The statement takes the values ${wanted}, and ${values.length} were given.`);
  }
  statement.setReadBigInts(true);
  return statement;
}

/**
 * The names of the values a statement takes. SQLite says where they stand: its expanded text is the
 * statement with another text in the place of each.
 */
function findValueNames({ sourceSQL, expandedSQL }: StatementSync): Set<string> {
  const names = new Set<string>();
  let expanded_at = 0;
  for (let at = 0; at < sourceSQL.length;) {
    if (sourceSQL[at] === expandedSQL[expanded_at]) {
      at += 1;
      expanded_at += 1;
      continue;
    }
    VALUE_NAME.lastIndex = at;
    const name = VALUE_NAME.exec(sourceSQL)?.[0] ?? sourceSQL.slice(at);
    names.add(name);
    at += name.length;
    expanded_at += NOT_GIVEN.length;
  }
  return names;
}

function nameOf(index: number): string {
  return `$${index + 1}`;
}

function byName(values: SqlValue[]) {
  return Object.fromEntries(values.map((value, index) => [nameOf(index), toSqlite(value)]));
}

function toSqlite(value: SqlValue) {
  // A flag is kept as a number, and PostgreSQL refuses a boolean there, where SQLite keeps 1 or 0.
  if (typeof value === 'boolean') throw new Error('A value is a boolean: give 1 or 0.');
  if (Number.isNaN(value)) throw new Error('A value is not a number, and SQLite would keep NULL.');
  // As a JavaScript number it would be a REAL, and 5 / 2 is then 2.5, where PostgreSQL has 2.
  return Number.isSafeInteger(value) ? BigInt(Number(value)) : value;
}

function readRow(row: Row): Row {
  return Object.fromEntries(Object.entries(row).map(([name, value]) => [name, fromSqlite(value)]));
}

/** As a number only when that is exact. Any other stays text, so that no digit is lost unseen. */
function fromSqlite(value: unknown): unknown {
  if (typeof value !== 'bigint') return value;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value.toString();
}

function countAllChanges(connection: DatabaseSync): unknown {
  return connection.prepare('SELECT total_changes() AS count').get()?.count;
}
