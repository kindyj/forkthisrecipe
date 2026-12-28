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
import { addSpend, AiSentError, type RecipeAi, type RecreationOutcome } from './recipe-ai.ts';

/**
 * Dishes by name. Google's page on structured answers has them together with a search as a preview
 * for some models, and does not name every model. So one question that does both is tried first. Once
 * the model has refused it, or answered with something else than was asked for, every dish that needs
 * a search takes two: one that searches and answers in plain text, and one that writes the recipe.
 * https://ai.google.dev/gemini-api/docs/structured-output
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
    const { answer, spend, web_search } = await ask(parts, {
      ...{ json_schema: RECREATION_SCHEMA, schema: recreationAnswerSchema },
      ...{ may_search, signal },
    });
    if (!answer.is_known) return { kind: 'unknown', web_search, spend };
    const { dish_name, maker_name, other_names } = answer;
    const content = recipeContentSchema.parse(answer);
    const dish = { dish_name, maker_name };
    return { kind: 'recreation', dish, other_names, content, web_search, spend };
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
      return { ...outcome, web_search: facts.web_search, spend };
    } catch (error) {
      // The first question was paid for, whatever became of the second.
      const message = error instanceof Error ? error.message : 'The recipe was not written.';
      const spend = error instanceof AiSentError ? error.spend : undefined;
      throw new AiSentError(message, spend ? addSpend(facts.spend, spend) : facts.spend);
    }
  }

  return {
    async nameDish(dish_text, signal) {
      const { answer, spend } = await ask([{ text: DISH_PROMPT }, { text: dish_text }], {
        ...{ json_schema: DISH_SCHEMA, schema: dishAnswerSchema, signal },
      });
      if (answer.names !== 'dish') return { kind: 'no_dish', why: answer.names, spend };
      const { dish_name, maker_name, is_search_needed } = answer;
      return { kind: 'dish', dish: { dish_name, maker_name }, is_search_needed, spend };
    },
    async recreate({ dish_name, maker_name }: NamedDish, { may_search, signal }) {
      const named = { text: JSON.stringify({ dish_name, maker_name }) };
      if (!may_search) return write([{ text: RECREATION_PROMPT }, named], { signal });
      const at_once = is_search_apart ? undefined : await searchAndWrite(named, signal);
      return at_once ?? searchThenWrite(named, signal);
    },
  };
}
