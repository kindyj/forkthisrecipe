import {
  addRecipeRequestSchema,
  addVersionRequestSchema,
  betaTesterRequestSchema,
  currentVersionRequestSchema,
  editCookingRequestSchema,
  importRecipeRequestSchema,
  logCookingRequestSchema,
  nextTimeStateRequestSchema,
  pasteRecipeRequestSchema,
  readPicturesRequestSchema,
  recipeContentSchema,
  removalRequestSchema,
  reportMistakeRequestSchema,
  type AiAllowance,
  type Cooking,
  type Recipe,
  type RecipeContent,
  type RecipeContentInput,
  type Recreation,
  type RecreatedRecipe,
  type ReportMistakeReply,
  type Source,
  type Version,
  type VersionFindings,
} from '@forkthisrecipe/shared';

import { noContent, refusal, type RecordedRequest } from './recorded-server';
import { answerKroger, findAtKroger, smallKroger } from './small-kroger';
import { answerRecreations, recreateFor, smallRecreations, summariesOf } from './small-recreations';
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

interface KeptRecipe {
  id: string;
  created_at_ms: number;
  source: Source | null;
  recreation: Recreation | null;
  where_from: string | null;
  versions: Omit<Version, 'is_current'>[];
  current_version_id: string;
}

/** What the stand-in AI makes of a change note: a version, or why there is none. */
type Rewriting =
  { change_summary: string; content: RecipeContent } | { version_outcome: string; message: string };

const PAGE_SIZE = 50;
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

  function addVersion(
    recipe: KeptRecipe,
    version: Pick<Version, 'id' | 'content' | 'change_summary' | 'made_by'>,
  ) {
    const version_number = recipe.versions.length + 1;
    const made = { made_by_member_id: null, created_at_ms: OPENED_AT_MS, check: null };
    recipe.versions.push({ ...version, ...made, version_number });
    recipe.current_version_id = version.id;
    return version.id;
  }

  function showRecipe(recipe: KeptRecipe): Recipe {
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
      recreation: recipe.recreation && creditOf(recipe.recreation),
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
    if (kind === 'admin') return answerBetaTesters(method, body);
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
    if (kind === 'cookings') return answerCooking(method, id, body);
    if (kind !== 'recipes') return undefined;

    if (id === '' && method === 'GET') {
      const { items, next_cursor } = page(box.recipes.map(showRecipe));
      return Response.json({ recipes: items, next_cursor });
    }
    if (method === 'POST' && ADDING_WAYS.includes(id)) return addSent(id, body);

    const recipe = box.recipes.find((kept) => kept.id === id);
    if (!recipe) return refusal(404, 'That recipe is not in your recipe box.');
    if (part === 'cookings' && method === 'POST') return logSent(recipe, body);
    if (part === 'cookings') {
      const { items, next_cursor } = page(box.cookings.filter(({ recipe_id }) => recipe_id === id));
      return Response.json({ cookings: items, next_cursor });
    }
    if (part === 'mistake-reports') {
      reportMistakeRequestSchema.parse(body);
      const reported = await box.report();
      if (reported instanceof Response) return reported;
      return Response.json({ ...reported, recipe: showRecipe(recipe) }, { status: 201 });
    }
    if (action === 'kroger-products') {
      const version = recipe.versions.find((kept) => kept.id === part_id);
      return findAtKroger(box, version, body);
    }
    if (part === 'versions' && action === 'check') return checkSent(recipe, part_id);
    if (part === 'versions' && method === 'POST') {
      const { made_from_version_id, ...sent } = addVersionRequestSchema.parse(body);
      const is_known = recipe.versions.some((kept) => kept.id === made_from_version_id);
      if (made_from_version_id !== undefined && !is_known) {
        return refusal(404, 'That version is not in your recipe box.');
      }
      addVersion(recipe, { ...sent, made_by: 'member' });
    } else if (part === 'versions') {
      const { versions } = showRecipe(recipe);
      if (part_id === undefined) {
        const { items, next_cursor } = page(versions);
        return Response.json({ versions: items, next_cursor });
      }
      const version = versions.find((kept) => kept.id === part_id);
      return version
        ? Response.json(version)
        : refusal(404, 'That version is not in your recipe box.');
    } else if (part === 'current-version') {
      recipe.current_version_id = currentVersionRequestSchema.parse(body).version_id;
    } else if (method === 'DELETE') {
      box.recipes = box.recipes.filter((kept) => kept !== recipe);
      return noContent();
    }
    return Response.json(showRecipe(recipe));
  }

  async function addSent(way: string, body: unknown) {
    if (way === '') {
      const { id, content } = addRecipeRequestSchema.parse(body);
      return Response.json(showRecipe(add(id, content, null)), { status: 201 });
    }
    if (way === 'from-dish' || way === 'from-recreation') return addRecreation(way, body);
    if (way === 'from-pictures') {
      const { id, where_from, may_recreate_dish } = readPicturesRequestSchema.parse(body);
      if (box.is_dish_in_pictures && may_recreate_dish) return addRecreation(way, { id });
      const content = await box.read();
      if (content instanceof Response) return content;
      const recipe = Object.assign(add(id, content, null), { where_from });
      const reply: RecreatedRecipe = { ...showRecipe(recipe), web_search: null };
      return Response.json(reply, { status: 201 });
    }
    const { id, url } =
      way === 'import'
        ? importRecipeRequestSchema.parse(body)
        : { ...pasteRecipeRequestSchema.parse(body), url: undefined };
    const source = box.sources.find((known) => known.url === url) ?? null;
    const had = source && box.recipes.find((kept) => kept.source === source);
    if (had) return Response.json(showRecipe(had));
    const content = source?.content ?? (await box.read());
    if (content instanceof Response) return content;
    return Response.json(showRecipe(add(id, content, source)), { status: 201 });
  }

  async function addRecreation(way: string, body: unknown) {
    const given = await recreateFor(box, way, body);
    if (given instanceof Response) return given;
    const { id, recreation, web_search } = given;
    const had = box.recipes.find((kept) => kept.recreation === recreation);
    const recipe = had ?? Object.assign(add(id, recreation.content, null), { recreation });
    const reply: RecreatedRecipe = { ...showRecipe(recipe), web_search };
    return Response.json(reply, { status: had ? 200 : 201 });
  }

  /** What a recipe says of its recreation, which is removed once the site has it no more. */
  function creditOf({ content: _content, ...named }: Recreation) {
    const is_removed = !box.recreations.some((kept) => kept.recreation_id === named.recreation_id);
    return { ...named, is_removed };
  }

  async function logSent(recipe: KeptRecipe, body: unknown) {
    const cooking = box.seedCooking(recipe.id, logCookingRequestSchema.parse(body));
    if (!cooking.change_note) {
      return Response.json({ cooking, version_outcome: 'no_change_note', message: null });
    }
    const made = await box.rewrite(cooking.change_note);
    if ('message' in made) return Response.json({ cooking, ...made });
    cooking.new_version_id = addVersion(recipe, { ...made, id: makeId(), made_by: 'ai' });
    cooking.new_version_number = recipe.versions.length;
    return Response.json({ cooking, version_outcome: 'made', message: null });
  }

  async function checkSent(recipe: KeptRecipe, version_id: string | undefined) {
    const version = recipe.versions.find((kept) => kept.id === version_id);
    if (!version) return refusal(404, 'That version is not in your recipe box.');
    const found = await box.check();
    if (found instanceof Response) return found;
    version.check = { ...found, checked_at_ms: OPENED_AT_MS };
    return Response.json({ ...version, is_current: version.id === recipe.current_version_id });
  }

  function answerCooking(method: string, id: string, body: unknown) {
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

  function answerBetaTesters(method: string, body: unknown) {
    if (method === 'GET') {
      const beta_testers = box.beta_testers.map((kept) => ({ email: kept, added_at_ms: 1 }));
      return Response.json({ beta_testers, next_cursor: null });
    }
    const { email } = betaTesterRequestSchema.parse(body);
    const others = box.beta_testers.filter((kept) => kept !== email);
    box.beta_testers = method === 'PUT' ? [...others, email].sort() : others;
    return noContent();
  }

  return box;
}

/** A cursor here is the place of the page's first item. */
function pageOf<Item>(items: Item[], cursor: string | null) {
  const start = Number(cursor ?? 0);
  const end = start + PAGE_SIZE;
  return { items: items.slice(start, end), next_cursor: end < items.length ? String(end) : null };
}
