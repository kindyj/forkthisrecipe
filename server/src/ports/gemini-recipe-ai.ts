import { recipeContentSchema } from '@forkthisrecipe/shared';
import type { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import {
  answerSchema,
  checkAnswerSchema,
  picturesAnswerSchema,
  readAnswerSchema,
  rewriteAnswerSchema,
} from './gemini-answers.ts';
import {
  CHECK_SCHEMA,
  geminiBody,
  picturePart,
  PICTURES_SCHEMA,
  READ_SCHEMA,
  REWRITE_SCHEMA,
  type GeminiPart,
} from './gemini-body.ts';
import {
  failureMessage,
  GEMINI_ORIGIN,
  geminiFailure,
  MAX_ANSWER_BYTES,
  refusalReason,
} from './gemini-failures.ts';
import { geminiFiles } from './gemini-files.ts';
import {
  CHECK_PROMPT,
  PICTURES_PROMPT,
  REWRITE_PROMPT,
  TEXT_PROMPT,
  VIDEO_PROMPT,
} from './gemini-prompts.ts';
import { AiSentError, type AiSpend, type ReadOutcome, type RecipeAi } from './recipe-ai.ts';
import { failureName, type SendRequest } from './send-request.ts';

const MODELS_URL = `${GEMINI_ORIGIN}/v1beta/models`;
const VIDEO_TIMEOUT_MS = 60_000;
const VIDEO_WAIT_MS = 1_000;
const TEXT_TIMEOUT_MS = 30_000;
/** With the 60 seconds the pictures have to arrive, 5 are left of the 125 that Cloudflare waits. */
const PICTURES_TIMEOUT_MS = 60_000;

/** What `fetch` fails with while it has no connection, so that nothing can have been sent. */
const NOT_CONNECTED = [
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
];

interface GeminiOptions {
  api_key: string;
  model_id: string;
  sendRequest?: SendRequest | undefined;
  /** Hears of a copy of a video that was left at Google. */
  log_error?: (error: unknown) => void;
  video_wait_ms?: number;
}

/**
 * Asks Google's Gemini over HTTPS. https://ai.google.dev/api/generate-content
 *
 * What it throws ends up in the server's log, so it names only the kind of failure and never what
 * was sent or answered.
 */
export function geminiRecipeAi({
  api_key,
  model_id,
  sendRequest = fetch,
  log_error = console.error,
  video_wait_ms = VIDEO_WAIT_MS,
}: GeminiOptions): RecipeAi {
  const files = geminiFiles({ api_key, sendRequest, log_error, video_wait_ms });

  async function ask<Schema extends z.ZodType>(
    parts: GeminiPart[],
    { json_schema, schema, signal }: { json_schema: object; schema: Schema; signal: AbortSignal },
  ): Promise<{ answer: z.output<Schema>; spend: AiSpend }> {
    const response = await send(geminiBody(parts, json_schema), signal);
    if (!response.ok) {
      // An error status says that the work was not done.
      throw geminiFailure(await refusalReason(response, signal));
    }
    const reply = answerSchema.safeParse(
      await readBoundedJson(response, MAX_ANSWER_BYTES, signal).catch((error: unknown) => {
        throw sentFailure(`its answer broke off (${failureName(error)})`);
      }),
    );
    const spend = spendOf(reply.data?.usageMetadata);
    const written = reply.data?.candidates[0]?.content?.parts
      .filter(({ thought }) => !thought)
      .map(({ text }) => text)
      .join('');
    const answer = schema.safeParse(parseJson(written ?? ''));
    if (!answer.success) {
      throw sentFailure('its answer could not be read', spend);
    }
    return { answer: answer.data, spend };
  }

  async function send(body: object, signal: AbortSignal): Promise<Response> {
    try {
      return await sendRequest(`${MODELS_URL}/${model_id}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': api_key },
        body: JSON.stringify(body),
        redirect: 'error',
        signal,
      });
    } catch (error) {
      const name = failureName(error);
      const reason = `it could not be reached (${name})`;
      throw NOT_CONNECTED.includes(name) ? geminiFailure(reason) : sentFailure(reason);
    }
  }

  function sentFailure(reason: string, spend = spendOf()): AiSentError {
    return new AiSentError(failureMessage(reason), spend);
  }

  function spendOf(usage: z.infer<typeof answerSchema>['usageMetadata'] = {}): AiSpend {
    const { promptTokenCount, candidatesTokenCount, thoughtsTokenCount } = usage;
    const is_output_known = candidatesTokenCount !== undefined || thoughtsTokenCount !== undefined;
    return {
      model_id,
      input_tokens: promptTokenCount ?? null,
      output_tokens: is_output_known
        ? (candidatesTokenCount ?? 0) + (thoughtsTokenCount ?? 0)
        : null,
    };
  }

  async function read(parts: GeminiPart[], signal: AbortSignal): Promise<ReadOutcome> {
    const options = { json_schema: READ_SCHEMA, schema: readAnswerSchema, signal };
    const { answer, spend } = await ask(parts, options);
    if (!answer.is_recipe) return { kind: 'not_a_recipe', spend };
    return { kind: 'recipe', content: recipeContentSchema.parse(answer), spend };
  }

  return {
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

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
