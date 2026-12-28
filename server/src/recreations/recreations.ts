import { randomUUID } from 'node:crypto';

import {
  recipeContentSchema,
  type NamedDish,
  type RecipeContent,
  type RecreationCredit,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import type { Database, Row } from '../ports/index.ts';
import { dishKey } from './dish-names.ts';

/** A recreation as the site keeps it. Nothing in it or beside it says who it was written for. */
export type KeptRecreation = RecreationCredit & { content: RecipeContent };

const rowSchema = z
  .object({
    id: z.string(),
    maker_name: z.string().nullable(),
    dish_name: z.string(),
    content: z.string(),
    is_removed: z.int(),
  })
  .transform(({ id, content, is_removed, ...names }): KeptRecreation => ({
    ...names,
    recreation_id: id,
    content: recipeContentSchema.parse(JSON.parse(content)),
    is_removed: is_removed === 1,
  }));

const SELECT_RECREATION = `SELECT recreations.id, maker_name, dish_name, content, is_removed
  FROM recreations`;

function parseRecreation(row: Row | undefined): KeptRecreation | undefined {
  return row && rowSchema.parse(row);
}

/** Also one that was removed, which a household's copy may still name. */
export function findRecreation(database: Database, id: string): KeptRecreation | undefined {
  return parseRecreation(database.get(`${SELECT_RECREATION} WHERE id = ?`, id));
}

export function findRecreationCredit(database: Database, id: string): RecreationCredit | undefined {
  const kept = findRecreation(database, id);
  if (!kept) return undefined;
  const { recreation_id, dish_name, maker_name, is_removed } = kept;
  return { recreation_id, dish_name, maker_name, is_removed };
}

/** The recreation a name leads to. A removed one has no names. */
export function findRecreationByKey(
  database: Database,
  name_key: string | undefined,
): KeptRecreation | undefined {
  if (name_key === undefined) return undefined;
  return parseRecreation(
    database.get(
      `${SELECT_RECREATION} JOIN recreation_names ON recreation_names.recreation_id = recreations.id
       WHERE name_key = ?`,
      name_key,
    ),
  );
}

interface NewRecreation {
  dish: NamedDish;
  /** What else the dish is called, of the same maker. */
  other_names: string[];
  /** What the dish was taken for before the AI gave its proper name. */
  asked_dish: NamedDish;
  content: RecipeContent;
  now_ms: number;
}

/**
 * Keeps a recreation under each of its names, or gives the one the site has for its proper name: the
 * first stands. A name that leads to another recreation already stays with that one.
 */
export function keepRecreation(
  database: Database,
  { dish, other_names, asked_dish, content, now_ms }: NewRecreation,
): KeptRecreation {
  const key = dishKey(dish);
  const asked_key = dishKey(asked_dish);
  return database.transaction(() => {
    const kept =
      findRecreationByKey(database, key) ??
      findRecreationByKey(database, asked_key) ??
      insertRecreation(database, { dish, content, now_ms });
    const others = other_names.map((dish_name) =>
      dishKey({ dish_name, maker_name: dish.maker_name }),
    );
    for (const name_key of new Set([key, asked_key, ...others])) {
      if (name_key === undefined) continue;
      database.run(
        'INSERT INTO recreation_names (name_key, recreation_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
        ...[name_key, kept.recreation_id],
      );
    }
    return kept;
  });
}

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
  return { recreation_id, dish_name, maker_name, content, is_removed: false };
}

/**
 * Takes a recreation off the site, and says whether there is one by that id. Households keep their
 * copies. Its names lead nowhere from then on, so whoever asks next has the dish written anew.
 */
export function removeRecreation(database: Database, id: string): boolean {
  return database.transaction(() => {
    const { changed_rows } = database.run('UPDATE recreations SET is_removed = 1 WHERE id = ?', id);
    database.run('DELETE FROM recreation_names WHERE recreation_id = ?', id);
    return changed_rows > 0;
  });
}
