import type { RecipeContent } from '@forkthisrecipe/shared';

import { ReplyError } from '../reply-error.ts';

/** What one answer cost. A count is null when the provider did not give it. */
export interface AiSpend {
  model_id: string;
  input_tokens: number | null;
  output_tokens: number | null;
}

export type ReadOutcome =
  | { kind: 'recipe'; content: RecipeContent; spend: AiSpend }
  | { kind: 'not_a_recipe'; spend: AiSpend };

export type RewriteOutcome =
  | { kind: 'recipe'; content: RecipeContent; change_summary: string; spend: AiSpend }
  /** The note does not say what to change, such as "everybody liked it". */
  | { kind: 'no_change'; spend: AiSpend };

/** Every call is paid for. One that fails throws, an `AiSentError` if it may have been paid for. */
export interface RecipeAi {
  readVideo(watch_url: string): Promise<ReadOutcome>;
  /** Reads a web page's text or what a member pasted. */
  readText(text: string): Promise<ReadOutcome>;
  rewrite(content: RecipeContent, change_note: string): Promise<RewriteOutcome>;
}

/**
 * The question was sent, so it may have been paid for, but no answer of any use came. A failure
 * before that is any other error.
 */
export class AiSentError extends Error {
  readonly spend: AiSpend;

  constructor(message: string, spend: AiSpend) {
    super(message);
    this.spend = spend;
  }
}

export class AiNotSetUpError extends ReplyError {
  constructor() {
    super(503, 'Reading recipes with AI is not set up yet. You can type the recipe in instead.');
  }
}
