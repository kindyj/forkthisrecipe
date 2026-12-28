import { recipeContentSchema, type NamedDish } from '@forkthisrecipe/shared';

import { dishAnswerSchema, recreationAnswerSchema } from './gemini-answers.ts';
import { DISH_SCHEMA, RECREATION_SCHEMA, type GeminiPart } from './gemini-body.ts';
import { QuestionRefusedError } from './gemini-failures.ts';
import type { GeminiQuestions } from './gemini-questions.ts';
import {
  DISH_PROMPT,
  FACTS_PROMPT,
  RECREATION_FROM_FACTS_PROMPT,
  RECREATION_PROMPT,
  SEARCHING_RECREATION_PROMPT,
} from './gemini-recreation-prompts.ts';
import { readNamedDish } from './named-dish.ts';
import { plainRecipe } from './plain-recipe.ts';
import { addSpend, AiSentError, type RecipeAi, type RecreationOutcome } from './recipe-ai.ts';

/**
 * Dishes by name. Google's page on structured answers has them together with a search as a preview
 * for some models, and does not name every model. So one question that does both is tried first. Once
 * the model has refused it, or answered with something else than was asked for, every dish that needs
 * a search takes two: one that searches and answers in plain text, and one that writes the recipe.
 * https://aistudio.google.com/docs/structured-output
 */
export function geminiRecreations(
  { ask, askForText }: GeminiQuestions,
  log_error: (error: unknown) => void,
): Pick<RecipeAi, 'nameDish' | 'recreate'> {
  let is_search_apart = false;

  async function write(
    parts: GeminiPart[],
    { may_search = false, signal }: { may_search?: boolean; signal: AbortSignal },
  ): Promise<RecreationOutcome> {
    const { answer, ...asked } = await ask(parts, {
      ...{ json_schema: RECREATION_SCHEMA, schema: recreationAnswerSchema },
      ...{ may_search, signal },
    });
    if (!answer.is_known) return { kind: 'unknown', ...asked };
    // The maker is settled before the recipe is written, so one that cannot be a name costs nothing.
    const dish = readNamedDish(answer) ?? readNamedDish({ ...answer, maker_name: null });
    const content = plainRecipe(recipeContentSchema.parse(answer));
    if (!dish || !content) return { kind: 'unknown', ...asked };
    return { kind: 'recreation', dish, content, ...asked };
  }

  /** Undefined when the model does not take such a question, which costs nothing. */
  async function searchAndWrite(
    named: GeminiPart,
    signal: AbortSignal,
  ): Promise<RecreationOutcome | undefined> {
    try {
      const parts = [{ text: SEARCHING_RECREATION_PROMPT }, named];
      return await write(parts, { may_search: true, signal });
    } catch (error) {
      if (error instanceof QuestionRefusedError) {
        is_search_apart = true;
        log_error(error);
        return undefined;
      }
      // Its answer was paid for and was not in the shape asked for. One that never came has no count.
      if (error instanceof AiSentError && error.spend.output_tokens !== null) {
        is_search_apart = true;
      }
      throw error;
    }
  }

  async function searchThenWrite(
    named: GeminiPart,
    signal: AbortSignal,
  ): Promise<RecreationOutcome> {
    const facts = await askForText(
      { parts: [{ text: FACTS_PROMPT }, named], may_search: true },
      signal,
    );
    const parts = [{ text: RECREATION_FROM_FACTS_PROMPT }, named, { text: facts.text }];
    try {
      const outcome = await write(parts, { signal });
      const spend = addSpend(facts.spend, outcome.spend);
      const { web_search, queries_count } = facts;
      return { ...outcome, web_search, queries_count, spend };
    } catch (error) {
      // The first question was paid for, whatever became of the second.
      const message = error instanceof Error ? error.message : 'The recipe was not written.';
      const spend = error instanceof AiSentError ? error.spend : undefined;
      const both = spend ? addSpend(facts.spend, spend) : facts.spend;
      throw new AiSentError(message, both, facts.queries_count);
    }
  }

  return {
    async nameDish(dish_text, signal) {
      const { answer, spend } = await ask([{ text: DISH_PROMPT }, { text: dish_text }], {
        ...{ json_schema: DISH_SCHEMA, schema: dishAnswerSchema, signal },
      });
      if (answer.names !== 'dish') return { kind: 'no_dish', why: answer.names, spend };
      const dish = readNamedDish(answer);
      if (!dish) return { kind: 'no_dish', why: 'unclear', spend };
      return { kind: 'dish', dish, is_search_needed: answer.is_search_needed, spend };
    },
    async recreate({ dish_name, maker_name }: NamedDish, { may_search, signal }) {
      const named = { text: JSON.stringify({ dish_name, maker_name }) };
      if (!may_search) return write([{ text: RECREATION_PROMPT }, named], { signal });
      const at_once = is_search_apart ? undefined : await searchAndWrite(named, signal);
      return at_once ?? searchThenWrite(named, signal);
    },
  };
}
