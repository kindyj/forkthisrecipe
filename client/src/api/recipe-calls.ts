import {
  aiAllowanceSchema,
  betaTesterListSchema,
  cookingListSchema,
  cookingSchema,
  hiddenSourceListSchema,
  krogerProductsSchema,
  krogerSetupSchema,
  krogerStoresSchema,
  krogerTripEndSchema,
  krogerTripSchema,
  logCookingReplySchema,
  recipeListSchema,
  recreatedRecipeSchema,
  recreationListSchema,
  recreationSchema,
  recipeSchema,
  reportMistakeReplySchema,
  sourceSchema,
  versionListSchema,
  versionSchema,
  type AddRecipeRequest,
  type AddVersionRequest,
  type AiAllowance,
  type BetaTesterList,
  type Cooking,
  type CookingList,
  type EditCookingRequest,
  type ImportRecipeRequest,
  type FindKrogerProductsRequest,
  type FindKrogerStoresRequest,
  type FinishKrogerTripRequest,
  type KrogerProducts,
  type KrogerSetup,
  type KrogerStores,
  type KrogerTrip,
  type KrogerTripEnd,
  type LogCookingReply,
  type LogCookingRequest,
  type NextTimeStateRequest,
  type PasteRecipeRequest,
  type ReadPicturesRequest,
  type Recipe,
  type RecipeList,
  type RecreateDishRequest,
  type RecreatedRecipe,
  type HiddenSourceList,
  type Recreation,
  type RecreationList,
  type SaveRecreationRequest,
  type RemovalRequest,
  type ReportMistakeReply,
  type ReportMistakeRequest,
  type Source,
  type StartKrogerTripRequest,
  type Version,
  type VersionList,
} from '@forkthisrecipe/shared';

/** The calls of the recipe box. A `cursor` is a list's `next_cursor`, for the page after it. */
export interface RecipeApi {
  listRecipes(cursor?: string): Promise<RecipeList>;
  getRecipe(recipe_id: string): Promise<Recipe>;
  addRecipe(adding: AddRecipeRequest): Promise<Recipe>;
  /** Takes over a minute when the AI has to watch a video. */
  importRecipe(importing: ImportRecipeRequest): Promise<Recipe>;
  pasteRecipe(pasting: PasteRecipeRequest): Promise<Recipe>;
  /** Sends the pictures themselves, which can take a while on a slow connection. */
  readPictures(reading: ReadPicturesRequest): Promise<RecreatedRecipe>;
  /** Takes up to two minutes when the AI has to look the dish up. */
  recreateDish(naming: RecreateDishRequest): Promise<RecreatedRecipe>;
  saveRecreation(saving: SaveRecreationRequest): Promise<Recipe>;
  removeRecipe(recipe_id: string): Promise<void>;

  listVersions(recipe_id: string, cursor?: string): Promise<VersionList>;
  getVersion(recipe_id: string, version_id: string): Promise<Version>;
  addVersion(recipe_id: string, adding: AddVersionRequest): Promise<Recipe>;
  setCurrentVersion(recipe_id: string, version_id: string): Promise<Recipe>;
  /** Waits for the AI, and answers with the version and its new check. */
  checkVersion(recipe_id: string, version_id: string): Promise<Version>;

  /** Waits for the AI to read the original again, which can take over a minute for a video. */
  reportMistake(recipe_id: string, reporting: ReportMistakeRequest): Promise<ReportMistakeReply>;

  listCookings(recipe_id: string, cursor?: string): Promise<CookingList>;
  /** Waits for the AI when there is a change note. */
  logCooking(recipe_id: string, logging: LogCookingRequest): Promise<LogCookingReply>;
  editCooking(cooking_id: string, editing: EditCookingRequest): Promise<Cooking>;
  deleteCooking(cooking_id: string): Promise<void>;
  setNextTimeState(cooking_id: string, state: NextTimeStateRequest['state']): Promise<Cooking>;

  /** Open to everybody. */
  getSource(source_id: string): Promise<Source>;
  /** Open to everybody. */
  requestRemoval(asking: RemovalRequest): Promise<void>;
  /** For an admin. */
  listHiddenSources(cursor?: string): Promise<HiddenSourceList>;
  /** For an admin. */
  restoreSource(source_id: string): Promise<void>;

  /** Open to everybody. */
  getRecreation(recreation_id: string): Promise<Recreation>;
  /** For an admin. */
  listRecreations(cursor?: string): Promise<RecreationList>;
  /** For an admin. */
  removeRecreation(recreation_id: string): Promise<void>;

  /** Whether the server can add to a Kroger cart. */
  getKrogerSetup(): Promise<KrogerSetup>;
  /** Has the server look for each ingredient of a version at Kroger. It can take most of a minute. */
  findKrogerProducts(
    recipe_id: string,
    version_id: string,
    at: FindKrogerProductsRequest,
  ): Promise<KrogerProducts>;
  /** Has the server ask Kroger for the stores near a ZIP code. */
  findKrogerStores(near: FindKrogerStoresRequest): Promise<KrogerStores>;
  /** Answers with Kroger's page, where the member signs in and agrees. */
  startKrogerTrip(starting: StartKrogerTripRequest): Promise<KrogerTrip>;
  /** Finishes a trip this member started, with what Kroger sent the browser back with. */
  finishKrogerTrip(brought: FinishKrogerTripRequest): Promise<KrogerTripEnd>;

  getAiAllowance(): Promise<AiAllowance>;
  listBetaTesters(cursor?: string): Promise<BetaTesterList>;
  addBetaTester(email: string): Promise<void>;
  removeBetaTester(email: string): Promise<void>;
}

type Call = (method: string, path: string, body?: unknown) => Promise<Response>;

interface Callers {
  /** For a route that is open to everybody. */
  call: Call;
  /** For a route that needs a member. */
  callSignedIn: Call;
}

export function recipeCalls({ call, callSignedIn }: Callers): RecipeApi {
  /** What a route answers, read by its schema. */
  async function read<Reply>(schema: { parse(reply: unknown): Reply }, answer: Promise<Response>) {
    return schema.parse(await (await answer).json());
  }

  return {
    listRecipes: (cursor) =>
      read(recipeListSchema, callSignedIn('GET', `/recipes${pageQuery(cursor)}`)),
    getRecipe: (recipe_id) => read(recipeSchema, callSignedIn('GET', recipePath(recipe_id))),
    addRecipe: (adding) => read(recipeSchema, callSignedIn('POST', '/recipes', adding)),
    importRecipe: (importing) =>
      read(recipeSchema, callSignedIn('POST', '/recipes/import', importing)),
    pasteRecipe: (pasting) =>
      read(recipeSchema, callSignedIn('POST', '/recipes/from-text', pasting)),
    readPictures: (reading) =>
      read(recreatedRecipeSchema, callSignedIn('POST', '/recipes/from-pictures', reading)),
    recreateDish: (naming) =>
      read(recreatedRecipeSchema, callSignedIn('POST', '/recipes/from-dish', naming)),
    saveRecreation: (saving) =>
      read(recipeSchema, callSignedIn('POST', '/recipes/from-recreation', saving)),
    async removeRecipe(recipe_id) {
      await callSignedIn('DELETE', recipePath(recipe_id));
    },

    listVersions: (recipe_id, cursor) =>
      read(
        versionListSchema,
        callSignedIn('GET', `${recipePath(recipe_id)}/versions${pageQuery(cursor)}`),
      ),
    getVersion: (recipe_id, version_id) =>
      read(versionSchema, callSignedIn('GET', versionPath(recipe_id, version_id))),
    addVersion: (recipe_id, adding) =>
      read(recipeSchema, callSignedIn('POST', `${recipePath(recipe_id)}/versions`, adding)),
    setCurrentVersion: (recipe_id, version_id) =>
      read(
        recipeSchema,
        callSignedIn('PUT', `${recipePath(recipe_id)}/current-version`, { version_id }),
      ),
    checkVersion: (recipe_id, version_id) =>
      read(versionSchema, callSignedIn('POST', `${versionPath(recipe_id, version_id)}/check`)),

    reportMistake: (recipe_id, reporting) =>
      read(
        reportMistakeReplySchema,
        callSignedIn('POST', `${recipePath(recipe_id)}/mistake-reports`, reporting),
      ),

    listCookings: (recipe_id, cursor) =>
      read(
        cookingListSchema,
        callSignedIn('GET', `${recipePath(recipe_id)}/cookings${pageQuery(cursor)}`),
      ),
    logCooking: (recipe_id, logging) =>
      read(
        logCookingReplySchema,
        callSignedIn('POST', `${recipePath(recipe_id)}/cookings`, logging),
      ),
    editCooking: (cooking_id, editing) =>
      read(cookingSchema, callSignedIn('PATCH', cookingPath(cooking_id), editing)),
    async deleteCooking(cooking_id) {
      await callSignedIn('DELETE', cookingPath(cooking_id));
    },
    setNextTimeState: (cooking_id, state) =>
      read(
        cookingSchema,
        callSignedIn('PUT', `${cookingPath(cooking_id)}/next-time-state`, { state }),
      ),

    getSource: (source_id) =>
      read(sourceSchema, call('GET', `/sources/${encodeURIComponent(source_id)}`)),
    async requestRemoval(asking) {
      await call('POST', '/removal-requests', asking);
    },
    listHiddenSources: (cursor) =>
      read(
        hiddenSourceListSchema,
        callSignedIn('GET', `/admin/hidden-sources${pageQuery(cursor)}`),
      ),
    async restoreSource(source_id) {
      await callSignedIn('POST', `/admin/hidden-sources/${encodeURIComponent(source_id)}/restore`);
    },

    getRecreation: (recreation_id) =>
      read(recreationSchema, call('GET', recreationPath(recreation_id))),
    listRecreations: (cursor) =>
      read(recreationListSchema, callSignedIn('GET', `/admin/recreations${pageQuery(cursor)}`)),
    async removeRecreation(recreation_id) {
      await callSignedIn('DELETE', `/admin${recreationPath(recreation_id)}`);
    },

    getKrogerSetup: () => read(krogerSetupSchema, callSignedIn('GET', '/kroger/setup')),
    findKrogerStores: (near) =>
      read(krogerStoresSchema, callSignedIn('POST', '/kroger/stores', near)),
    findKrogerProducts: (recipe_id, version_id, at) =>
      read(
        krogerProductsSchema,
        callSignedIn('POST', `${versionPath(recipe_id, version_id)}/kroger-products`, at),
      ),
    startKrogerTrip: (starting) =>
      read(krogerTripSchema, callSignedIn('POST', '/kroger/trips', starting)),
    finishKrogerTrip: (brought) =>
      read(krogerTripEndSchema, callSignedIn('POST', '/kroger/trips/finish', brought)),

    getAiAllowance: () => read(aiAllowanceSchema, callSignedIn('GET', '/ai-allowance')),
    listBetaTesters: (cursor) =>
      read(betaTesterListSchema, callSignedIn('GET', `/admin/beta-testers${pageQuery(cursor)}`)),
    async addBetaTester(email) {
      await callSignedIn('PUT', '/admin/beta-testers', { email });
    },
    async removeBetaTester(email) {
      await callSignedIn('DELETE', '/admin/beta-testers', { email });
    },
  };
}

// An id may come from the address of a screen, so it is not taken to be one.
const recipePath = (recipe_id: string) => `/recipes/${encodeURIComponent(recipe_id)}`;
const versionPath = (recipe_id: string, version_id: string) =>
  `${recipePath(recipe_id)}/versions/${encodeURIComponent(version_id)}`;
const cookingPath = (cooking_id: string) => `/cookings/${encodeURIComponent(cooking_id)}`;
const recreationPath = (recreation_id: string) =>
  `/recreations/${encodeURIComponent(recreation_id)}`;
const pageQuery = (cursor?: string) =>
  cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`;
