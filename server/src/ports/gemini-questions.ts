import type { WebSearch } from '@forkthisrecipe/shared';
import type { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import { answerSchema, type Grounding } from './gemini-answers.ts';
import { geminiBody, type GeminiPart, type GeminiQuestion } from './gemini-body.ts';
import {
  failureMessage,
  GEMINI_ORIGIN,
  geminiFailure,
  MAX_ANSWER_BYTES,
  QuestionRefusedError,
  refusalReason,
} from './gemini-failures.ts';
import { AiSentError, type AiSpend } from './recipe-ai.ts';
import { failureName, type SendRequest } from './send-request.ts';

const MODELS_URL = `${GEMINI_ORIGIN}/v1beta/models`;

/** What `fetch` fails with while it has no connection, so that nothing can have been sent. */
const NOT_CONNECTED = [
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
];

interface QuestionOptions {
  api_key: string;
  model_id: string;
  sendRequest: SendRequest;
}

interface Asked {
  spend: AiSpend;
  /** Null when the model did not search the web. */
  web_search: WebSearch | null;
  /** How many searches the answer reports, or null when that cannot be read. */
  queries_count: number | null;
}

export type GeminiQuestions = ReturnType<typeof geminiQuestions>;

/**
 * Asks Google's Gemini over HTTPS. https://ai.google.dev/api/generate-content
 *
 * What it throws ends up in the server's log, so it names only the kind of failure and never what
 * was sent or answered.
 */
export function geminiQuestions({ api_key, model_id, sendRequest }: QuestionOptions) {
  /** Asks for an answer in JSON. */
  async function ask<Schema extends z.ZodType>(
    parts: GeminiPart[],
    {
      schema,
      signal,
      ...question
    }: { json_schema: object; schema: Schema; signal: AbortSignal; may_search?: boolean },
  ): Promise<Asked & { answer: z.output<Schema> }> {
    const { text, ...asked } = await askForText({ parts, ...question }, signal);
    const answer = schema.safeParse(parseJson(text));
    if (!answer.success) throw sentFailure('its answer could not be read', asked);
    return { answer: answer.data, ...asked };
  }

  async function askForText(
    question: GeminiQuestion,
    signal: AbortSignal,
  ): Promise<Asked & { text: string }> {
    const response = await send(geminiBody(question), signal);
    if (!response.ok) {
      // An error status says that the work was not done.
      const message = failureMessage(await refusalReason(response, signal));
      throw response.status === 400 ? new QuestionRefusedError(message) : new Error(message);
    }
    const reply = answerSchema.safeParse(
      await readBoundedJson(response, MAX_ANSWER_BYTES, signal).catch((error: unknown) => {
        throw sentFailure(`its answer broke off (${failureName(error)})`);
      }),
    );
    const candidate = reply.data?.candidates[0];
    const text = candidate?.content?.parts
      .filter(({ thought }) => !thought)
      .map((part) => part.text)
      .join('');
    const grounding = candidate?.groundingMetadata;
    const asked = {
      spend: spendOf(reply.data?.usageMetadata),
      web_search: webSearchOf(grounding),
      queries_count: reply.success ? (grounding ? grounding.queries_count : 0) : null,
    };
    if (!text) throw sentFailure('its answer could not be read', asked);
    return { text, ...asked };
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

  function sentFailure(
    reason: string,
    { spend, queries_count }: Omit<Asked, 'web_search'> = { spend: spendOf(), queries_count: null },
  ): AiSentError {
    return new AiSentError(failureMessage(reason), spend, queries_count);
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

  return { ask, askForText };
}

function webSearchOf(grounding: Grounding | undefined): WebSearch | null {
  if (!grounding) return null;
  const { queries, suggestions_html } = grounding;
  if (queries.length === 0 && suggestions_html === null) return null;
  return { suggestions_html, queries };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
