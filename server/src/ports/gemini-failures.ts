import { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';

export const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com';
export const MAX_ANSWER_BYTES = 1024 * 1024;

const refusalSchema = z.object({ error: z.object({ status: z.string().regex(/^[A-Z_]+$/) }) });

/** A failure for the server's log: only its kind, and never what was sent or answered. */
export function geminiFailure(reason: string): Error {
  return new Error(failureMessage(reason));
}

export function failureMessage(reason: string): string {
  return `Gemini could not be used: ${reason}.`;
}

/** Answered 400: the model does not take a question of this form, and has done no work on it. */
export class QuestionRefusedError extends Error {}

/** What an answer with an error status says went wrong. */
export async function refusalReason(response: Response, signal: AbortSignal): Promise<string> {
  // A proxy in between may answer with something other than JSON.
  const body = await readBoundedJson(response, MAX_ANSWER_BYTES, signal).catch(() => undefined);
  const refusal = refusalSchema.safeParse(body);
  // Such as `RESOURCE_EXHAUSTED`.
  const status = refusal.success ? refusal.data.error.status : 'no reason given';
  return `it answered ${response.status} (${status})`;
}
