import {
  addRecipeRequestSchema,
  addVersionRequestSchema,
  currentVersionRequestSchema,
  importRecipeRequestSchema,
  pasteRecipeRequestSchema,
} from '@forkthisrecipe/shared';
import { Router, type Request, type Response } from 'express';

import { signedIn, type CountAttempt, type SignedInMember } from '../auth/index.ts';
import { sentCursor } from '../pages.ts';
import { parseBody } from '../reply-error.ts';
import type { RecreationOptions } from '../recreations/index.ts';
import { sourceReader, type SourceReaderOptions } from '../sources/index.ts';
import { importRecipe, recipePaster, type Added } from './adding.ts';
import { versionChecker } from './checking.ts';
import { addRecipe, getRecipe, hasRecipe, listRecipes, recipeNotFound } from './recipes.ts';
import {
  addCurrentVersion,
  getVersion,
  hasVersion,
  listVersions,
  setCurrentVersion,
  type RecipeKey,
} from './versions.ts';

export interface RecipeOptions extends SourceReaderOptions, RecreationOptions {
  countAttempt: CountAttempt;
}

export function recipeRoutes(options: RecipeOptions): Router {
  const { database, clock, countAttempt } = options;
  const readSource = sourceReader(options);
  const pasteRecipe = recipePaster(options);
  const checkVersion = versionChecker(options);
  const router = Router();

  router.get(
    '/recipes',
    signedIn(options, ({ household_id }, request, response) => {
      response.json(listRecipes(database, household_id, sentCursor(request)));
    }),
  );

  router.post(
    '/recipes',
    signedIn(options, (member, request, response) => {
      const { id, content } = parseBody(addRecipeRequestSchema, request.body);
      const adding = { member, now_ms: clock.now().getTime() };
      const recipe = { id, content, made_by: 'member' as const, origin: null };
      answerAdded(response, addRecipe(database, adding, recipe));
    }),
  );

  router.post(
    '/recipes/import',
    signedIn(options, async (member, request, response) => {
      const sent = parseBody(importRecipeRequestSchema, request.body);
      countAttempt('recipe_import', request);
      answerAdded(response, await importRecipe(options, readSource, { member, sent }));
    }),
  );

  router.post(
    '/recipes/from-text',
    signedIn(options, async (member, request, response) => {
      const sent = parseBody(pasteRecipeRequestSchema, request.body);
      countAttempt('recipe_import', request);
      answerAdded(response, await pasteRecipe(member, sent));
    }),
  );

  router.get(
    '/recipes/:recipe_id',
    signedIn(options, (member, request, response) => {
      response.json(getRecipe(database, keyOf(member, request)));
    }),
  );

  router.delete(
    '/recipes/:recipe_id',
    signedIn(options, (member, request, response) => {
      const { household_id, recipe_id } = keyOf(member, request);
      const { changed_rows } = database.run(
        'DELETE FROM recipes WHERE household_id = ? AND id = ?',
        ...[household_id, recipe_id],
      );
      if (changed_rows === 0) throw recipeNotFound();
      response.status(204).end();
    }),
  );

  router.get(
    '/recipes/:recipe_id/versions',
    signedIn(options, (member, request, response) => {
      const key = keyOf(member, request);
      const cursor = sentCursor(request);
      if (!hasRecipe(database, key)) throw recipeNotFound();
      response.json(listVersions(database, key, cursor));
    }),
  );

  router.get(
    '/recipes/:recipe_id/versions/:version_id',
    signedIn(options, (member, request, response) => {
      const version_id = String(request.params.version_id);
      response.json(getVersion(database, keyOf(member, request), version_id));
    }),
  );

  router.post(
    '/recipes/:recipe_id/versions/:version_id/check',
    signedIn(options, async (member, request, response) => {
      const version_id = String(request.params.version_id);
      countAttempt('version_check', request);
      response.json(await checkVersion(member, keyOf(member, request), version_id));
    }),
  );

  router.post(
    '/recipes/:recipe_id/versions',
    signedIn(options, (member, request, response) => {
      const key = keyOf(member, request);
      const sent = parseBody(addVersionRequestSchema, request.body);
      const now_ms = clock.now().getTime();
      const added = database.transaction(() => {
        if (!hasRecipe(database, key)) throw recipeNotFound();
        const is_new = !hasVersion(database, key, sent.id);
        if (is_new) {
          const { made_from_version_id = null } = sent;
          if (made_from_version_id !== null) getVersion(database, key, made_from_version_id);
          addCurrentVersion(database, key, {
            ...{ ...sent, made_from_version_id, made_by: 'member' },
            ...{ member_id: member.id, now_ms },
          });
        }
        return { recipe: getRecipe(database, key), is_new };
      });
      answerAdded(response, added);
    }),
  );

  router.put(
    '/recipes/:recipe_id/current-version',
    signedIn(options, (member, request, response) => {
      const key = keyOf(member, request);
      const { version_id } = parseBody(currentVersionRequestSchema, request.body);
      const { id } = getVersion(database, key, version_id);
      setCurrentVersion(database, key, id);
      response.json(getRecipe(database, key));
    }),
  );

  return router;
}

function keyOf({ household_id }: SignedInMember, request: Request): RecipeKey {
  return { household_id, recipe_id: String(request.params.recipe_id) };
}

/** 201 for what this request added, 200 for what was there already. */
export function answerAdded(response: Response, { recipe, is_new }: Added) {
  response.status(is_new ? 201 : 200).json(recipe);
}
