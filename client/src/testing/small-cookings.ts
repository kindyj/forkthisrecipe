import {
  editCookingRequestSchema,
  logCookingRequestSchema,
  nextTimeStateRequestSchema,
  type Cooking,
  type RecipeContent,
} from '@forkthisrecipe/shared';

import { noContent, refusal } from './recorded-server';
import { addVersion, type KeptRecipe } from './small-versions';
import { OPENED_AT_MS } from './still-device';

/** What the stand-in AI makes of a change note: a version, or why there is none. */
export type Rewriting =
  { change_summary: string; content: RecipeContent } | { version_outcome: string; message: string };

interface CookingBox {
  recipes: KeptRecipe[];
  cookings: Cooking[];
}

type LoggingBox = CookingBox & { rewrite: (change_note: string) => Promise<Rewriting> };

export function addCooking(
  box: CookingBox,
  recipe_id: string,
  fields: Partial<Cooking>,
  makeId: () => string,
) {
  const recipe = box.recipes.find(({ id }) => id === recipe_id);
  const version = recipe?.versions.at(-1);
  if (!version) throw new Error('No such recipe.');
  const cooking: Cooking = {
    id: makeId(),
    recipe_id,
    version_id: version.id,
    version_number: version.version_number,
    cooked_at_ms: OPENED_AT_MS,
    utc_offset_mins: 0,
    verdict: 'make_again',
    change_note: null,
    next_time_note: null,
    next_time_state: fields.next_time_note ? 'open' : 'none',
    new_version_id: null,
    new_version_number: null,
    logged_by_member_id: null,
    ...fields,
  };
  box.cookings.unshift(cooking);
  return cooking;
}

export async function logSent(
  box: LoggingBox,
  recipe: KeptRecipe,
  body: unknown,
  makeId: () => string,
) {
  const cooking = addCooking(box, recipe.id, logCookingRequestSchema.parse(body), makeId);
  if (!cooking.change_note) {
    return Response.json({ cooking, version_outcome: 'no_change_note', message: null });
  }
  const made = await box.rewrite(cooking.change_note);
  if ('message' in made) return Response.json({ cooking, ...made });
  cooking.new_version_id = addVersion(recipe, { ...made, id: makeId(), made_by: 'ai' });
  cooking.new_version_number = recipe.versions.length;
  return Response.json({ cooking, version_outcome: 'made', message: null });
}

export function answerCooking(box: CookingBox, method: string, id: string, body: unknown) {
  const cooking = box.cookings.find((kept) => kept.id === id);
  if (!cooking) return refusal(404, 'That cooking is not in your recipe box.');
  if (method === 'DELETE') {
    box.cookings = box.cookings.filter((kept) => kept !== cooking);
    return noContent();
  }
  if (method === 'PUT') {
    cooking.next_time_state = nextTimeStateRequestSchema.parse(body).state;
  } else {
    Object.assign(cooking, editCookingRequestSchema.parse(body));
  }
  if (cooking.next_time_note === null) cooking.next_time_state = 'none';
  else if (cooking.next_time_state === 'none') cooking.next_time_state = 'open';
  return Response.json(cooking);
}
