import {
  findKrogerProductsRequestSchema,
  findKrogerStoresRequestSchema,
  finishKrogerTripRequestSchema,
  startKrogerTripRequestSchema,
  type KrogerProduct,
  type KrogerProductAtStore,
  type KrogerStore,
  type KrogerTripEnd,
  type Version,
} from '@forkthisrecipe/shared';

/** The first of Kroger's pages, where the small server sends whoever has chosen. */
export const KROGER_PAGE = 'https://api.kroger.com/v1/connect/oauth2/authorize?state=s-1';

/** What the small server knows of Kroger. A test fills it in. */
export function smallKroger() {
  return {
    /** What Kroger has for each ingredient, by its name. While undefined, Kroger is not set up. */
    kroger: undefined as Record<string, KrogerProduct[]> | undefined,
    /** The fewer words that found what is in `kroger`, by the name that found nothing whole. */
    kroger_shorter_terms: {} as Record<string, string>,
    /** The stores near every ZIP code. */
    kroger_stores: [] as KrogerStore[],
    /** What a store says of a product, by its number. Kroger knows no other store than these. */
    kroger_shelves: {} as Record<string, Record<string, KrogerProductAtStore>>,
    /** How many of a recipe's ingredients are looked for at Kroger. */
    kroger_limit: 40,
    /** How a trip to Kroger ends, or the server's refusal to finish it. */
    kroger_end: { outcome: 'expired', items_count: null, modality: null, recipe_id: null } as
      KrogerTripEnd | Response,
  };
}

type SmallKroger = ReturnType<typeof smallKroger>;

export function answerKroger(
  box: SmallKroger,
  [kind, part]: [kind: string, part: string | undefined],
  body: unknown,
) {
  if (kind === 'setup') return Response.json({ is_set_up: box.kroger !== undefined });
  if (kind === 'stores') {
    findKrogerStoresRequestSchema.parse(body);
    return Response.json({ stores: box.kroger_stores });
  }
  if (part === 'finish') {
    finishKrogerTripRequestSchema.parse(body);
    const { kroger_end } = box;
    return kroger_end instanceof Response ? kroger_end : Response.json(kroger_end);
  }
  startKrogerTripRequestSchema.parse(body);
  return Response.json({ address: KROGER_PAGE }, { status: 201 });
}

export function findAtKroger(
  box: SmallKroger,
  version: Pick<Version, 'content'> | undefined,
  body: unknown,
) {
  const { store_id } = findKrogerProductsRequestSchema.parse(body ?? {});
  const shelf = store_id === undefined ? undefined : box.kroger_shelves[store_id];
  const is_store_refused = store_id !== undefined && shelf === undefined;
  const productsFor = (name: string) =>
    (is_store_refused ? [] : (box.kroger?.[name] ?? [])).map((product) => ({
      ...product,
      at_store: shelf?.[product.upc] ?? null,
    }));
  const { ingredients = [] } = version?.content ?? {};
  return Response.json({
    ingredients: ingredients.slice(0, box.kroger_limit).map((ingredient) => ({
      ...ingredient,
      products: productsFor(ingredient.name),
      is_name_too_short: ingredient.name.length < 3,
      shorter_term: box.kroger_shorter_terms[ingredient.name] ?? null,
    })),
    not_searched: ingredients.slice(box.kroger_limit).map(({ name }) => name),
    is_store_refused,
  });
}
