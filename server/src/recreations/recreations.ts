import { randomUUID } from 'node:crypto';

import {
  recipeContentSchema,
  type NamedDish,
  type RecipeContent,
  type Recreation,
  type RecreationCredit,
  type RecreationList,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import { PAGE_SIZE, pageOf, readTimeCursor, timeCursor } from '../pages.ts';
import type { Database } from '../ports/index.ts';
import { dishKey, isLikelySameMaker } from './dish-names.ts';

/** A recreation as the site keeps it. Nothing in it or beside it says who it was written for. */
export type KeptRecreation = Omit<Recreation, 'content'> & { content: RecipeContent };

const creditSchema = z
  .object({
    recreation_id: z.string(),
    dish_name: z.string(),
    maker_name: z.string().nullable(),
    is_removed: z.int(),
  })
  .transform((row): RecreationCredit => ({ ...row, is_removed: row.is_removed === 1 }));

const keptSchema = z
  .object({
    recreation_id: z.string(),
    dish_name: z.string(),
    maker_name: z.string().nullable(),
    content: z.string(),
  })
  .transform((row): KeptRecreation => ({
    ...row,
    content: recipeContentSchema.parse(JSON.parse(row.content)),
  }));

const summaryRowsSchema = z.array(
  z.object({
    recreation_id: z.string(),
    dish_name: z.string(),
    maker_name: z.string().nullable(),
    created_at_ms: z.int(),
  }),
);

const SELECT_KEPT = `SELECT recreations.id AS recreation_id, dish_name, maker_name, content
  FROM recreations`;

/** One that is on the site. */
export function findRecreation(database: Database, id: string): KeptRecreation | undefined {
  const row = database.get(`${SELECT_KEPT} WHERE id = ? AND is_removed = 0`, id);
  return row && keptSchema.parse(row);
}

/** A page of those on the site, the newest first. */
export function listRecreations(database: Database, cursor: string | undefined): RecreationList {
  const { at_ms, id } = readTimeCursor(cursor);
  const rows = database.all(
    `SELECT id AS recreation_id, dish_name, maker_name, created_at_ms FROM recreations
     WHERE is_removed = 0 AND (created_at_ms, id) < (?, ?)
     ORDER BY created_at_ms DESC, id DESC LIMIT ?`,
    ...[at_ms, id, PAGE_SIZE + 1],
  );
  const { page, next_cursor } = pageOf(summaryRowsSchema.parse(rows), (last) =>
    timeCursor({ at_ms: last.created_at_ms, id: last.recreation_id }),
  );
  return { recreations: page, next_cursor };
}

/** Also of one that was removed, which a household's copy still names. */
export function findRecreationCredit(database: Database, id: string): RecreationCredit | undefined {
  const row = database.get(
    `SELECT id AS recreation_id, dish_name, maker_name, is_removed FROM recreations WHERE id = ?`,
    id,
  );
  return row && creditSchema.parse(row);
}

/** The recreation a dish's name leads to. */
export function findRecreationOf(database: Database, dish: NamedDish): KeptRecreation | undefined {
  const row = database.get(
    `${SELECT_KEPT} JOIN recreation_names ON recreation_names.recreation_id = recreations.id
     WHERE name_key = ?`,
    dishKey(dish) ?? null,
  );
  return row && keptSchema.parse(row);
}

/** Whether a household has a recipe from a recreation. */
export function isInHousehold(
  database: Database,
  household_id: string,
  recreation_id: string,
): boolean {
  const row = database.get(
    'SELECT id FROM recipes WHERE household_id = ? AND recreation_id = ?',
    ...[household_id, recreation_id],
  );
  return row !== undefined;
}

interface NewRecreation {
  /** As the AI named it with its recipe. */
  dish: NamedDish;
  /** The dish it was written for, as it was named before. */
  asked_dish: NamedDish;
  content: RecipeContent;
  now_ms: number;
}

/**
 * Keeps a recreation under its proper name, or gives the one that has that name as its own: the first
 * stands. The name it was asked for by leads there too, so that asking the same again needs no new
 * recipe, but never in place of what that name leads to already.
 */
export function keepRecreation(
  database: Database,
  { dish: written_dish, asked_dish, content, now_ms }: NewRecreation,
): KeptRecreation {
  const dish = settleNames(asked_dish, written_dish);
  return database.transaction(() => {
    const kept =
      findByProperName(database, dish) ?? insertRecreation(database, { dish, content, now_ms });
    const asked_key = dishKey(asked_dish);
    if (asked_key !== undefined) {
      database.run(
        `INSERT INTO recreation_names (name_key, recreation_id, is_proper) VALUES (?, ?, 0)
         ON CONFLICT DO NOTHING`,
        ...[asked_key, kept.recreation_id],
      );
    }
    return kept;
  });
}

/**
 * The maker stays the one the dish was asked for by, so that no name leads to a dish of another. The
 * name is corrected only to one that this maker has for a dish: nobody's dish could become any other,
 * and what another maker calls its dish may be something else here.
 */
function settleNames(asked: NamedDish, written: NamedDish): NamedDish {
  return isLikelySameMaker(asked.maker_name, written.maker_name)
    ? { ...asked, dish_name: written.dish_name }
    : asked;
}

function findByProperName(database: Database, dish: NamedDish): KeptRecreation | undefined {
  const row = database.get(
    `${SELECT_KEPT} JOIN recreation_names ON recreation_names.recreation_id = recreations.id
     WHERE name_key = ? AND is_proper = 1`,
    dishKey(dish) ?? null,
  );
  return row && keptSchema.parse(row);
}

/** Its proper name is its own from then on, also if another was asked for by it. */
function insertRecreation(
  database: Database,
  { dish, content, now_ms }: Pick<NewRecreation, 'dish' | 'content' | 'now_ms'>,
): KeptRecreation {
  const { dish_name, maker_name } = dish;
  const recreation_id = randomUUID();
  database.run(
    `INSERT INTO recreations (id, maker_name, dish_name, content, created_at_ms)
     VALUES (?, ?, ?, ?, ?)`,
    ...[recreation_id, maker_name, dish_name, JSON.stringify(content), now_ms],
  );
  const name_key = dishKey(dish);
  if (name_key !== undefined) {
    database.run(
      `INSERT INTO recreation_names (name_key, recreation_id, is_proper) VALUES (?, ?, 1)
       ON CONFLICT DO UPDATE SET recreation_id = excluded.recreation_id, is_proper = 1`,
      ...[name_key, recreation_id],
    );
  }
  return { recreation_id, dish_name, maker_name, content };
}

/**
 * Takes a recreation off the site with its recipe, and says whether there is one by that id. What is
 * left is the dish and its maker, which the households that keep a copy are shown. Its names lead
 * nowhere from then on, so whoever asks next has the dish written anew.
 */
export function removeRecreation(database: Database, id: string): boolean {
  return database.transaction(() => {
    const { changed_rows } = database.run(
      'UPDATE recreations SET is_removed = 1, content = NULL WHERE id = ?',
      id,
    );
    database.run('DELETE FROM recreation_names WHERE recreation_id = ?', id);
    return changed_rows > 0;
  });
}
