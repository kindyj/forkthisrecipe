import { recipeContentSchema } from '@forkthisrecipe/shared';

import {
  checkAnswerSchema,
  picturesAnswerSchema,
  readAnswerSchema,
  rewriteAnswerSchema,
} from './gemini-answers.ts';
import {
  CHECK_SCHEMA,
  picturePart,
  PICTURES_SCHEMA,
  READ_SCHEMA,
  REWRITE_SCHEMA,
  type GeminiPart,
} from './gemini-body.ts';
import { geminiFiles } from './gemini-files.ts';
import {
  CHECK_PROMPT,
  PICTURES_PROMPT,
  REWRITE_PROMPT,
  TEXT_PROMPT,
  VIDEO_PROMPT,
} from './gemini-prompts.ts';
import { geminiQuestions } from './gemini-questions.ts';
import { geminiRecreations } from './gemini-recreations.ts';
import { readNamedDish } from './named-dish.ts';
import type { ReadOutcome, RecipeAi } from './recipe-ai.ts';
import type { SendRequest } from './send-request.ts';

const VIDEO_TIMEOUT_MS = 60_000;
const VIDEO_WAIT_MS = 1_000;
const TEXT_TIMEOUT_MS = 30_000;
/** With the 60 seconds the pictures have to arrive, 5 are left of the 125 that Cloudflare waits. */
const PICTURES_TIMEOUT_MS = 60_000;

interface GeminiOptions {
  api_key: string;
  model_id: string;
  sendRequest?: SendRequest | undefined;
  /** Hears of a copy of a video that was left at Google, and of a kind of question it refuses. */
  log_error?: (error: unknown) => void;
  video_wait_ms?: number;
}

/** Recipes by Google's Gemini. */
export function geminiRecipeAi({
  api_key,
  model_id,
  sendRequest = fetch,
  log_error = console.error,
  video_wait_ms = VIDEO_WAIT_MS,
}: GeminiOptions): RecipeAi {
  const files = geminiFiles({ api_key, sendRequest, log_error, video_wait_ms });
  const questions = geminiQuestions({ api_key, model_id, sendRequest });
  const { ask } = questions;

  async function read(parts: GeminiPart[], signal: AbortSignal): Promise<ReadOutcome> {
    const options = { json_schema: READ_SCHEMA, schema: readAnswerSchema, signal };
    const { answer, spend } = await ask(parts, options);
    if (!answer.is_recipe) return { kind: 'not_a_recipe', spend };
    return { kind: 'recipe', content: recipeContentSchema.parse(answer), spend };
  }

  return {
    ...geminiRecreations(questions, log_error),
    readVideo: (watch_url) =>
      read(
        [{ file_data: { file_uri: watch_url } }, { text: VIDEO_PROMPT }],
        AbortSignal.timeout(VIDEO_TIMEOUT_MS),
      ),
    readVideoFile: (video, signal) =>
      files.lend(video, signal, (file_uri) =>
        read(
          [{ file_data: { mime_type: video.mime_type, file_uri } }, { text: VIDEO_PROMPT }],
          signal,
        ),
      ),
    readText: (text) =>
      read([{ text: TEXT_PROMPT }, { text }], AbortSignal.timeout(TEXT_TIMEOUT_MS)),
    async readPictures(pictures) {
      const { answer, spend } = await ask(
        [{ text: PICTURES_PROMPT }, ...pictures.map(picturePart)],
        {
          json_schema: PICTURES_SCHEMA,
          schema: picturesAnswerSchema,
          signal: AbortSignal.timeout(PICTURES_TIMEOUT_MS),
        },
      );
      if ('dish_name' in answer) {
        const { is_search_needed } = answer;
        const dish = readNamedDish(answer);
        if (dish) return { kind: 'dish', dish, is_search_needed, spend };
      }
      if (answer.seen !== 'written_recipe') return { kind: 'no_recipe', seen: answer.seen, spend };
      return { kind: 'recipe', content: recipeContentSchema.parse(answer), spend };
    },
    async rewrite(content, change_note) {
      const { answer, spend } = await ask(
        [{ text: REWRITE_PROMPT }, { text: JSON.stringify(content) }, { text: change_note }],
        {
          json_schema: REWRITE_SCHEMA,
          schema: rewriteAnswerSchema,
          signal: AbortSignal.timeout(TEXT_TIMEOUT_MS),
        },
      );
      if (!answer.is_changed) return { kind: 'no_change', spend };
      const { change_summary } = answer;
      return { kind: 'recipe', content: recipeContentSchema.parse(answer), change_summary, spend };
    },
    async check(content, earlier) {
      const recipes = earlier ? [content, earlier] : [content];
      const { answer, spend } = await ask(
        [{ text: CHECK_PROMPT }, ...recipes.map((recipe) => ({ text: JSON.stringify(recipe) }))],
        {
          json_schema: CHECK_SCHEMA,
          schema: checkAnswerSchema,
          signal: AbortSignal.timeout(TEXT_TIMEOUT_MS),
        },
      );
      const hasStep = (number: number) => number >= 1 && number <= content.steps.length;
      const findings = answer.findings.map(({ step_number, ...finding }) => ({
        ...finding,
        step_number: step_number !== null && hasStep(step_number) ? step_number : null,
      }));
      return { check: { summary: answer.summary, findings }, spend };
    },
  };
}
