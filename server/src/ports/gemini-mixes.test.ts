// What the AI is told about a dish that is also sold as a mix (issue 99), read from what is sent.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { geminiRecipeAi } from './gemini-recipe-ai.ts';
import type { RecipeAi } from './recipe-ai.ts';

const A_MIX_IS_THE_DISH =
  /A mix or kit that is sold for making a dish is not a dish of its own\. If one is asked for or shown, such as a boxed biscuit mix, treat it as a request for the dish that is made with it: "dish_name" is that dish, without "mix" or "kit"\./;
const FROM_BASIC_INGREDIENTS =
  /Write the recipe from basic ingredients, never from a branded mix or kit, also if what was found or the maker's own description uses one\./;
const NO_WORD_OF_A_MIX =
  /Do not say anywhere in the recipe that a shop-bought mix or kit for the dish exists\./;

const DISH = { maker_name: 'Example Diner', dish_name: 'Biscuits' };
const signal = new AbortController().signal;

const saying = (text: string) =>
  Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
const refusing = () => Response.json({ error: { status: 'INVALID_ARGUMENT' } }, { status: 400 });

/**
 * What goes with each question of one request. Gemini's answers are of no use, so a request ends in
 * an error, which is not what is looked at here.
 */
async function instructionsOf(
  request: (recipe_ai: RecipeAi) => Promise<unknown>,
  ...answers: (() => Response)[]
): Promise<string[]> {
  const sent: string[] = [];
  const recipe_ai = geminiRecipeAi({
    ...{ api_key: 'not-a-key', model_id: 'gemini-test-model' },
    log_error: () => {},
    sendRequest: async (_url, init) => {
      const body: { contents: { parts: { text?: string }[] }[] } = JSON.parse(String(init.body));
      sent.push(body.contents[0]?.parts.map(({ text }) => text ?? '').join('\n') ?? '');
      return (answers.shift() ?? (() => saying('no use')))();
    },
  });
  await assert.rejects(request(recipe_ai));
  return sent;
}

const NAMING = {
  'a typed name': (recipe_ai: RecipeAi) => recipe_ai.nameDish('biscuit mix', signal),
  pictures: (recipe_ai: RecipeAi) => recipe_ai.readPictures(['AAAA']),
};

for (const [asked_by, request] of Object.entries(NAMING)) {
  test(`a mix asked for by ${asked_by} is the dish`, async () => {
    const [instructions = ''] = await instructionsOf(request);
    assert.match(instructions, A_MIX_IS_THE_DISH);
  });
}

async function writingInstructions(): Promise<Record<string, string>> {
  const recreate = (may_search: boolean) => (recipe_ai: RecipeAi) =>
    recipe_ai.recreate(DISH, { may_search, signal });
  const [without_search = ''] = await instructionsOf(recreate(false));
  const [with_search = ''] = await instructionsOf(recreate(true));
  const [, , from_facts = ''] = await instructionsOf(recreate(true), refusing, () =>
    saying('A mix makes it.'),
  );
  return { without_search, with_search, from_facts };
}

const RULES = {
  'is written from basic ingredients': FROM_BASIC_INGREDIENTS,
  'does not say that a mix can be bought': NO_WORD_OF_A_MIX,
};

for (const [says, rule] of Object.entries(RULES)) {
  test(`a recreation ${says}, however it is written`, async () => {
    for (const [way, instructions] of Object.entries(await writingInstructions())) {
      assert.match(instructions, rule, way);
    }
  });
}
