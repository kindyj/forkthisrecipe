import {
  aiAllowanceSchema,
  betaTesterListSchema,
  cookingListSchema,
  cookingSchema,
  logCookingReplySchema,
  recipeListSchema,
  recipeSchema,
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
  type LogCookingReply,
  type LogCookingRequest,
  type NextTimeStateRequest,
  type PasteRecipeRequest,
  type Recipe,
  type RecipeList,
  type RemovalRequest,
  type Source,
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
  removeRecipe(recipe_id: string): Promise<void>;

  listVersions(recipe_id: string, cursor?: string): Promise<VersionList>;
  getVersion(recipe_id: string, version_id: string): Promise<Version>;
  addVersion(recipe_id: string, adding: AddVersionRequest): Promise<Recipe>;
  setCurrentVersion(recipe_id: string, version_id: string): Promise<Recipe>;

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
    async removeRecipe(recipe_id) {
      await callSignedIn('DELETE', recipePath(recipe_id));
    },

    listVersions: (recipe_id, cursor) =>
      read(
        versionListSchema,
        callSignedIn('GET', `${recipePath(recipe_id)}/versions${pageQuery(cursor)}`),
      ),
    getVersion: (recipe_id, version_id) =>
      read(
        versionSchema,
        callSignedIn('GET', `${recipePath(recipe_id)}/versions/${encodeURIComponent(version_id)}`),
      ),
    addVersion: (recipe_id, adding) =>
      read(recipeSchema, callSignedIn('POST', `${recipePath(recipe_id)}/versions`, adding)),
    setCurrentVersion: (recipe_id, version_id) =>
      read(
        recipeSchema,
        callSignedIn('PUT', `${recipePath(recipe_id)}/current-version`, { version_id }),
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

    getAiAllowance: () => read(aiAllowanceSchema, callSignedIn('GET', '/ai-allowance')),
    listBetaTesters: (cursor) =>
      read(betaTesterListSchema, callSignedIn('GET', `/admin/beta-testers${pageQuery(cursor)}`)),
    async addBetaTester(email) {
      await callSignedIn('PUT', betaTesterPath(email));
    },
    async removeBetaTester(email) {
      await callSignedIn('DELETE', betaTesterPath(email));
    },
  };
}

// An id may come from the address of a screen, so it is not taken to be one.
const recipePath = (recipe_id: string) => `/recipes/${encodeURIComponent(recipe_id)}`;
const cookingPath = (cooking_id: string) => `/cookings/${encodeURIComponent(cooking_id)}`;
const betaTesterPath = (email: string) => `/admin/beta-testers/${encodeURIComponent(email)}`;
const pageQuery = (cursor?: string) =>
  cursor === undefined ? '' : `?cursor=${encodeURIComponent(cursor)}`;
