import {
  findingSchema,
  MAX_FINDINGS,
  recipeContentSchema,
  versionFindingsSchema,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import {
  CHECK_SCHEMA,
  geminiBody,
  READ_SCHEMA,
  REWRITE_SCHEMA,
  type GeminiPart,
} from './gemini-body.ts';
import { CHECK_PROMPT, REWRITE_PROMPT, TEXT_PROMPT, VIDEO_PROMPT } from './gemini-prompts.ts';
import { AiSentError, type AiSpend, type ReadOutcome, type RecipeAi } from './recipe-ai.ts';
import { failureName, type SendRequest } from './send-request.ts';

const MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const VIDEO_TIMEOUT_MS = 60_000;
const TEXT_TIMEOUT_MS = 30_000;
const MAX_ANSWER_BYTES = 1024 * 1024;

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
}

const tokenCountSchema = z.int().nonnegative().optional().catch(undefined);
const answerSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(z.object({ text: z.string().default(''), thought: z.boolean().optional() }))
              .default([]),
          })
          .optional(),
      }),
    )
    .default([]),
  usageMetadata: z
    .object({
      promptTokenCount: tokenCountSchema,
      candidatesTokenCount: tokenCountSchema,
      // Thinking is billed as output, and is not in the count above.
      thoughtsTokenCount: tokenCountSchema,
    })
    .default({}),
});
const refusalSchema = z.object({ error: z.object({ status: z.string().regex(/^[A-Z_]+$/) }) });

const readAnswerSchema = z.union([
  z.object({ is_recipe: z.literal(false) }),
  recipeContentSchema.extend({ is_recipe: z.literal(true) }),
]);
const rewriteAnswerSchema = z.union([
  z.object({ is_changed: z.literal(false) }),
  recipeContentSchema.extend({
    is_changed: z.literal(true),
    change_summary: z.string().trim().min(1).max(300),
  }),
]);

/** Takes any step number, so that a wrong one is dropped without the rest of the answer. */
const checkAnswerSchema = versionFindingsSchema.extend({
  findings: z.array(findingSchema.extend({ step_number: z.int().nullable() })).max(MAX_FINDINGS),
});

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
}: GeminiOptions): RecipeAi {
  async function ask<Schema extends z.ZodType>(
    parts: GeminiPart[],
    {
      json_schema,
      schema,
      timeout_ms,
    }: { json_schema: object; schema: Schema; timeout_ms: number },
  ): Promise<{ answer: z.output<Schema>; spend: AiSpend }> {
    const response = await send(geminiBody(parts, json_schema), timeout_ms);
    if (!response.ok) {
      // An error status says that the work was not done.
      const reason = `it answered ${response.status} (${await refusalStatus(response)})`;
      throw new Error(failureMessage(reason));
    }
    const reply = answerSchema.safeParse(
      await readBoundedJson(response, MAX_ANSWER_BYTES).catch((error: unknown) => {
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

  async function send(body: object, timeout_ms: number): Promise<Response> {
    try {
      return await sendRequest(`${MODELS_URL}/${model_id}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': api_key },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeout_ms),
      });
    } catch (error) {
      const name = failureName(error);
      const reason = `it could not be reached (${name})`;
      throw NOT_CONNECTED.includes(name) ? new Error(failureMessage(reason)) : sentFailure(reason);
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

  async function read(parts: GeminiPart[], timeout_ms: number): Promise<ReadOutcome> {
    const options = { json_schema: READ_SCHEMA, schema: readAnswerSchema, timeout_ms };
    const { answer, spend } = await ask(parts, options);
    if (!answer.is_recipe) return { kind: 'not_a_recipe', spend };
    return { kind: 'recipe', content: recipeContentSchema.parse(answer), spend };
  }

  return {
    readVideo: (watch_url) =>
      read([{ file_data: { file_uri: watch_url } }, { text: VIDEO_PROMPT }], VIDEO_TIMEOUT_MS),
    readText: (text) => read([{ text: TEXT_PROMPT }, { text }], TEXT_TIMEOUT_MS),
    async rewrite(content, change_note) {
      const { answer, spend } = await ask(
        [{ text: REWRITE_PROMPT }, { text: JSON.stringify(content) }, { text: change_note }],
        {
          json_schema: REWRITE_SCHEMA,
          schema: rewriteAnswerSchema,
          timeout_ms: TEXT_TIMEOUT_MS,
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
        { json_schema: CHECK_SCHEMA, schema: checkAnswerSchema, timeout_ms: TEXT_TIMEOUT_MS },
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

function failureMessage(reason: string): string {
  return `Gemini could not be used: ${reason}.`;
}

/** Such as `RESOURCE_EXHAUSTED`. A proxy in between may answer with something other than JSON. */
async function refusalStatus(response: Response): Promise<string> {
  const body = await readBoundedJson(response, MAX_ANSWER_BYTES).catch(() => undefined);
  const refusal = refusalSchema.safeParse(body);
  return refusal.success ? refusal.data.error.status : 'no reason given';
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
