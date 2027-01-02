import {
  addVersionRequestSchema,
  currentVersionRequestSchema,
  type Cooking,
  type Recipe,
  type Recreation,
  type Source,
  type Version,
  type VersionFindings,
} from '@forkthisrecipe/shared';

import { refusal } from './recorded-server';
import { pageOf } from './small-pages';
import { OPENED_AT_MS } from './still-device';

export interface KeptRecipe {
  id: string;
  created_at_ms: number;
  source: Source | null;
  recreation: Recreation | null;
  where_from: string | null;
  versions: Omit<Version, 'is_current'>[];
  current_version_id: string;
}

/** What of the box a recipe is shown with. */
interface ShownBox {
  cookings: Cooking[];
  recreations: Pick<Recreation, 'recreation_id'>[];
}

type VersionsBox = ShownBox & { check: () => Promise<VersionFindings | Response> };

export function addVersion(
  recipe: KeptRecipe,
  version: Pick<Version, 'id' | 'content' | 'change_summary' | 'made_by'>,
) {
  const version_number = recipe.versions.length + 1;
  const made = { made_by_member_id: null, created_at_ms: OPENED_AT_MS, check: null };
  recipe.versions.push({ ...version, ...made, version_number });
  recipe.current_version_id = version.id;
  return version.id;
}

export function showRecipe(box: ShownBox, recipe: KeptRecipe): Recipe {
  const versions = recipe.versions
    .map((version) => ({ ...version, is_current: version.id === recipe.current_version_id }))
    .reverse();
  const current_version = versions.find(({ is_current }) => is_current);
  if (!current_version) throw new Error('A recipe has a current version.');
  const cookings = box.cookings.filter(({ recipe_id }) => recipe_id === recipe.id);
  const open_notes = cookings.filter(({ next_time_state }) => next_time_state === 'open');
  return {
    id: recipe.id,
    title: current_version.content.title,
    current_version_number: current_version.version_number,
    times_cooked: cookings.length,
    last_cooking: cookings[0] ?? null,
    open_next_time_count: open_notes.length,
    created_at_ms: recipe.created_at_ms,
    added_by_member_id: null,
    source: recipe.source,
    recreation: recipe.recreation && creditOf(box, recipe.recreation),
    where_from: recipe.where_from,
    current_version,
    versions,
    versions_next_cursor: null,
    open_next_time_notes: open_notes.map((cooking) => ({
      ...cooking,
      cooking_id: cooking.id,
      next_time_note: cooking.next_time_note ?? '',
    })),
  };
}

/** What a recipe says of its recreation, which is removed once the site has it no more. */
function creditOf(box: ShownBox, { content: _content, ...named }: Recreation) {
  const is_removed = !box.recreations.some((kept) => kept.recreation_id === named.recreation_id);
  return { ...named, is_removed };
}

interface VersionRequest {
  method: string;
  part: 'versions' | 'current-version';
  part_id: string | undefined;
  action: string | undefined;
  body: unknown;
  cursor: string | null;
}

/** The routes of a recipe's versions, and of which one is current. */
export function answerVersions(
  box: VersionsBox,
  recipe: KeptRecipe,
  { method, part, part_id, action, body, cursor }: VersionRequest,
) {
  if (part === 'versions' && action === 'check') return checkSent(box, recipe, part_id);
  if (part === 'versions' && method === 'POST') {
    const { made_from_version_id, ...sent } = addVersionRequestSchema.parse(body);
    const is_known = recipe.versions.some((kept) => kept.id === made_from_version_id);
    if (made_from_version_id !== undefined && !is_known) {
      return refusal(404, 'That version is not in your recipe box.');
    }
    addVersion(recipe, { ...sent, made_by: 'member' });
  } else if (part === 'versions') {
    const { versions } = showRecipe(box, recipe);
    if (part_id === undefined) {
      const { items, next_cursor } = pageOf(versions, cursor);
      return Response.json({ versions: items, next_cursor });
    }
    const version = versions.find((kept) => kept.id === part_id);
    return version
      ? Response.json(version)
      : refusal(404, 'That version is not in your recipe box.');
  } else {
    recipe.current_version_id = currentVersionRequestSchema.parse(body).version_id;
  }
  return Response.json(showRecipe(box, recipe));
}

async function checkSent(box: VersionsBox, recipe: KeptRecipe, version_id: string | undefined) {
  const version = recipe.versions.find((kept) => kept.id === version_id);
  if (!version) return refusal(404, 'That version is not in your recipe box.');
  const found = await box.check();
  if (found instanceof Response) return found;
  version.check = { ...found, checked_at_ms: OPENED_AT_MS };
  return Response.json({ ...version, is_current: version.id === recipe.current_version_id });
}
