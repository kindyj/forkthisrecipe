import {
  readPicturesRequestSchema,
  recipeContentSchema,
  recreateDishRequestSchema,
  saveRecreationRequestSchema,
  type Recreation,
  type RecreationSummary,
  type WebSearch,
} from '@forkthisrecipe/shared';

import { noContent, refusal } from './recorded-server';
import { OPENED_AT_MS } from './still-device';

/** One on the site, written when the screen was opened unless it says otherwise. */
type KeptRecreation = Recreation & { created_at_ms?: number };

/** A recreation for a test to put on the site. */
export const BIG_ONE: Recreation = {
  recreation_id: 'cccccccc-0000-4000-8000-000000000001',
  dish_name: 'Big One',
  maker_name: 'Example Burger',
  content: recipeContentSchema.parse({
    title: 'Homemade Big One',
    ingredients: [{ quantity_text: '400 g', name: 'minced beef' }],
    steps: ['Fry the patties until no pink is left.'],
  }),
};

const SENT_PICTURES = readPicturesRequestSchema.pick({ id: true });

type Recreating = { recreation: Recreation; web_search: WebSearch | null };

/** What the small server knows of recreations. */
export function smallRecreations() {
  return {
    /** The last one is the newest. */
    recreations: [] as KeptRecreation[],
    /** Whether the stand-in AI sees a dish in pictures, and not a written recipe. */
    is_dish_in_pictures: false,
    /** Stands in for the AI that is given a dish. */
    recreate: async (): Promise<Recreating | Response> => ({
      recreation: BIG_ONE,
      web_search: null,
    }),
  };
}

type SmallRecreations = ReturnType<typeof smallRecreations>;

/** The recreation that a request to add one leads to, which the site has from then on. */
export async function recreateFor(
  box: SmallRecreations,
  way: string,
  body: unknown,
): Promise<(Recreating & { id: string }) | Response> {
  if (way === 'from-recreation') {
    const { id, recreation_id } = saveRecreationRequestSchema.parse(body);
    const recreation = box.recreations.find((kept) => kept.recreation_id === recreation_id);
    return recreation ? { id, recreation, web_search: null } : noSuchRecipe();
  }
  const schema = way === 'from-dish' ? recreateDishRequestSchema : SENT_PICTURES;
  const { id } = schema.parse(body);
  const given = await box.recreate();
  if (given instanceof Response) return given;
  if (!box.recreations.includes(given.recreation)) box.recreations.push(given.recreation);
  return { id, ...given };
}

/** What an admin's list says of each, the newest first. */
export const summariesOf = ({ recreations }: SmallRecreations): RecreationSummary[] =>
  recreations
    .map(({ content: _content, created_at_ms = OPENED_AT_MS, ...named }) => ({
      ...named,
      created_at_ms,
    }))
    .reverse();

export function answerRecreations(box: SmallRecreations, method: string, id: string) {
  const recreation = box.recreations.find((kept) => kept.recreation_id === id);
  if (!recreation) return noSuchRecipe();
  if (method === 'GET') return Response.json(recreation);
  box.recreations = box.recreations.filter((kept) => kept !== recreation);
  return noContent();
}

const noSuchRecipe = () => refusal(404, 'There is no such recipe.');
