import { geminiRecipeAi } from './gemini-recipe-ai.ts';
import { AiNotSetUpError, type RecipeAi } from './recipe-ai.ts';
import type { SendRequest } from './send-request.ts';

interface RecipeAiOptions {
  gemini_api_key: string | undefined;
  gemini_model: string;
  sendRequest?: SendRequest;
}

async function refuse(): Promise<never> {
  throw new AiNotSetUpError();
}

/** Gemini when there is a key for it, otherwise a refusal. `description` says which, for the log. */
export function chooseRecipeAi({ gemini_api_key, gemini_model, sendRequest }: RecipeAiOptions): {
  recipe_ai: RecipeAi;
  description: string;
} {
  if (gemini_api_key === undefined) {
    return {
      recipe_ai: {
        readVideo: refuse,
        readVideoFile: refuse,
        readText: refuse,
        readPictures: refuse,
        rewrite: refuse,
        check: refuse,
        nameDish: refuse,
        recreate: refuse,
      },
      description: 'No AI provider is configured. Recipes can only be typed in.',
    };
  }
  return {
    recipe_ai: geminiRecipeAi({ api_key: gemini_api_key, model_id: gemini_model, sendRequest }),
    description: `Recipes are read by Gemini, with the model ${gemini_model}.`,
  };
}
