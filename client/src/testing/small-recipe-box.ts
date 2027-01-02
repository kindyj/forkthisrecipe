import {
  addRecipeRequestSchema,
  importRecipeRequestSchema,
  pasteRecipeRequestSchema,
  readPicturesRequestSchema,
  recipeContentSchema,
  removalRequestSchema,
  reportMistakeRequestSchema,
  type AiAllowance,
  type Cooking,
  type RecipeContent,
  type RecipeContentInput,
  type RecreatedRecipe,
  type ReportMistakeReply,
  type Source,
  type VersionFindings,
} from '@forkthisrecipe/shared';

import { noContent, refusal, type RecordedRequest } from './recorded-server';
import { answerBetaTesters } from './small-beta-testers';
import { addCooking, answerCooking, logSent, type Rewriting } from './small-cookings';
import { answerKroger, findAtKroger, smallKroger } from './small-kroger';
import { pageOf } from './small-pages';
import { answerRecreations, recreateFor, smallRecreations, summariesOf } from './small-recreations';
import { addVersion, answerVersions, showRecipe, type KeptRecipe } from './small-versions';
import { OPENED_AT_MS } from './still-device';

export const PANCAKES: RecipeContent = recipeContentSchema.parse({
  title: 'Pancakes',
  servings_text: '4',
  cook_mins: 80,
  ingredients: [
    { quantity_text: '200 g', name: 'flour' },
    { name: 'salt', note: 'a pinch' },
  ],
  steps: ['Mix everything.', 'Fry in a hot pan.'],
});

/** A source for a test to put on the site. */
export const VIDEO: Source = {
  source_id: 'aaaaaaaa-0000-4000-8000-000000000001',
  kind: 'youtube',
  url: 'https://www.youtube.com/watch?v=abcdefghijk',
  title: 'Pancakes in five minutes',
  creator_name: 'Video Cook',
  creator_url: 'https://www.youtube.com/@videocook',
  is_hidden: false,
  content: PANCAKES,
  created_at_ms: 1,
};

const ADDING_WAYS = [
  ...['', 'import', 'from-text', 'from-pictures'],
  ...['from-dish', 'from-recreation'],
];

/**
 * The recipe side of the small server: it keeps a box and answers as `docs/decisions/0006` says.
 * The real server is out of reach, because the client may not import it.
 */
export function smallRecipeBox() {
  let ids_made = 0;
  const makeId = () => {
    ids_made += 1;
    return `bbbbbbbb-0000-4000-8000-${String(ids_made).padStart(12, '0')}`;
  };

  const box = {
    recipes: [] as KeptRecipe[],
    cookings: [] as Cooking[],
    sources: [] as Source[],
    beta_testers: [] as string[],
    allowance: {
      tier: 'free',
      uses_allowed: 5,
      uses_left: 3,
      renews_at_ms: Date.UTC(2026, 1, 1),
    } as AiAllowance,
    /** Stands in for the AI. A test replaces it to refuse, or to hold its answer. */
    read: async (): Promise<RecipeContent | Response> => PANCAKES,
    rewrite: async (change_note: string): Promise<Rewriting> => ({
      change_summary: change_note,
      content: { ...PANCAKES, notes: `Rewritten: ${change_note}` },
    }),

    check: async (): Promise<VersionFindings | Response> => ({
      summary: 'It holds together.',
      findings: [],
    }),

    /** What comes of a report of a mistake, or the server's refusal. */
    report: async (): Promise<Omit<ReportMistakeReply, 'recipe'> | Response> => ({
      outcome: 'confirmed',
      message: 'Your own recipe is corrected. The shared recipe is corrected too.',
    }),

    ...smallKroger(),
    ...smallRecreations(),

    /** Puts a recipe in the box, typed unless it has a source. */
    seedRecipe(content: RecipeContentInput = PANCAKES, source: Source | null = null) {
      const kept = add(makeId(), recipeContentSchema.parse(content), source);
      return { id: kept.id, version_id: kept.current_version_id };
    },
    seedVersion(recipe_id: string, change_summary: string, content = PANCAKES) {
      const recipe = box.recipes.find(({ id }) => id === recipe_id);
      if (!recipe) throw new Error('No such recipe.');
      return addVersion(recipe, { id: makeId(), content, change_summary, made_by: 'member' });
    },
    seedCooking(recipe_id: string, fields: Partial<Cooking> = {}) {
      return addCooking(box, recipe_id, fields, makeId);
    },
    answer,
  };

  function add(id: string, content: RecipeContent, source: Source | null) {
    const recipe: KeptRecipe = {
      ...{ id, source, recreation: null, where_from: null, versions: [], current_version_id: '' },
      created_at_ms: OPENED_AT_MS,
    };
    const made_by = source ? 'import' : 'member';
    addVersion(recipe, { id: makeId(), content, change_summary: null, made_by });
    box.recipes.unshift(recipe);
    return recipe;
  }

  /** Nothing for a path that is not the recipe box's. */
  async function answer({ method, url, body }: RecordedRequest): Promise<Response | undefined> {
    const { pathname, searchParams } = new URL(url);
    const [, , ...parts] = pathname.split('/').map(decodeURIComponent);
    const [kind, id = '', part, part_id, action] = parts;
    const page = <Item>(items: Item[]) => pageOf(items, searchParams.get('cursor'));

    if (kind === 'ai-allowance') return Response.json(box.allowance);
    if (kind === 'kroger') return answerKroger(box, [id, part], body);
    if (kind === 'admin' && id === 'recreations' && part === undefined) {
      const { items, next_cursor } = page(summariesOf(box));
      return Response.json({ recreations: items, next_cursor });
    }
    if (kind === 'recreations' || part === 'recreations' || id === 'recreations') {
      return answerRecreations(box, method, part ?? id);
    }
    if (kind === 'admin') return answerBetaTesters(box, method, body);
    if (kind === 'removal-requests') {
      const { address } = removalRequestSchema.parse(body);
      const source = box.sources.find((known) => known.url === address);
      if (!source) return refusal(404, 'No recipe on this site comes from that address.');
      source.is_hidden = true;
      return noContent();
    }
    if (kind === 'sources') {
      const source = box.sources.find((known) => known.source_id === id && !known.is_hidden);
      return source ? Response.json(source) : refusal(404, 'There is no such recipe.');
    }
    if (kind === 'cookings') return answerCooking(box, method, id, body);
    if (kind !== 'recipes') return undefined;

    if (id === '' && method === 'GET') {
      const { items, next_cursor } = page(box.recipes.map((kept) => showRecipe(box, kept)));
      return Response.json({ recipes: items, next_cursor });
    }
    if (method === 'POST' && ADDING_WAYS.includes(id)) return addSent(id, body);

    const recipe = box.recipes.find((kept) => kept.id === id);
    if (!recipe) return refusal(404, 'That recipe is not in your recipe box.');
    if (part === 'cookings' && method === 'POST') return logSent(box, recipe, body, makeId);
    if (part === 'cookings') {
      const { items, next_cursor } = page(box.cookings.filter(({ recipe_id }) => recipe_id === id));
      return Response.json({ cookings: items, next_cursor });
    }
    if (part === 'mistake-reports') {
      reportMistakeRequestSchema.parse(body);
      const reported = await box.report();
      if (reported instanceof Response) return reported;
      return Response.json({ ...reported, recipe: showRecipe(box, recipe) }, { status: 201 });
    }
    if (action === 'kroger-products') {
      const version = recipe.versions.find((kept) => kept.id === part_id);
      return findAtKroger(box, version, body);
    }
    if (part === 'versions' || part === 'current-version') {
      const cursor = searchParams.get('cursor');
      return answerVersions(box, recipe, { method, part, part_id, action, body, cursor });
    }
    if (method === 'DELETE') {
      box.recipes = box.recipes.filter((kept) => kept !== recipe);
      return noContent();
    }
    return Response.json(showRecipe(box, recipe));
  }

  async function addSent(way: string, body: unknown) {
    if (way === '') {
      const { id, content } = addRecipeRequestSchema.parse(body);
      return Response.json(showRecipe(box, add(id, content, null)), { status: 201 });
    }
    if (way === 'from-dish' || way === 'from-recreation') return addRecreation(way, body);
    if (way === 'from-pictures') {
      const { id, where_from, may_recreate_dish } = readPicturesRequestSchema.parse(body);
      if (box.is_dish_in_pictures && may_recreate_dish) return addRecreation(way, { id });
      const content = await box.read();
      if (content instanceof Response) return content;
      const recipe = Object.assign(add(id, content, null), { where_from });
      const reply: RecreatedRecipe = { ...showRecipe(box, recipe), web_search: null };
      return Response.json(reply, { status: 201 });
    }
    const { id, url } =
      way === 'import'
        ? importRecipeRequestSchema.parse(body)
        : { ...pasteRecipeRequestSchema.parse(body), url: undefined };
    const source = box.sources.find((known) => known.url === url) ?? null;
    const had = source && box.recipes.find((kept) => kept.source === source);
    if (had) return Response.json(showRecipe(box, had));
    const content = source?.content ?? (await box.read());
    if (content instanceof Response) return content;
    return Response.json(showRecipe(box, add(id, content, source)), { status: 201 });
  }

  async function addRecreation(way: string, body: unknown) {
    const given = await recreateFor(box, way, body);
    if (given instanceof Response) return given;
    const { id, recreation, web_search } = given;
    const had = box.recipes.find((kept) => kept.recreation === recreation);
    const recipe = had ?? Object.assign(add(id, recreation.content, null), { recreation });
    const reply: RecreatedRecipe = { ...showRecipe(box, recipe), web_search };
    return Response.json(reply, { status: had ? 200 : 201 });
  }

  return box;
}
