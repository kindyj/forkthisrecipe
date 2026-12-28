import type { RecipeContent, VersionFindings } from '@forkthisrecipe/shared';

import { ReplyError } from '../reply-error.ts';
import type { VideoFile } from './video-files.ts';

/**
 * What one use cost. A count is null when the provider did not give it, and all of it is null when a
 * use counts though nothing was asked.
 */
export interface AiSpend {
  model_id: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
}

export type ReadOutcome =
  | { kind: 'recipe'; content: RecipeContent; spend: AiSpend }
  | { kind: 'not_a_recipe'; spend: AiSpend };

/** What pictures show when no written recipe can be read in them. */
export type SeenInstead =
  /** A dish, a menu or a packaged food. */
  | 'food'
  /** Plainly no food and no recipe. */
  | 'not_food'
  /** Blurred, dark or cut off, or it cannot be told what they show. */
  | 'unreadable';

export type PicturesOutcome =
  | { kind: 'recipe'; content: RecipeContent; spend: AiSpend }
  | { kind: 'no_recipe'; seen: SeenInstead; spend: AiSpend };

export type RewriteOutcome =
  | { kind: 'recipe'; content: RecipeContent; change_summary: string; spend: AiSpend }
  /** The note does not say what to change, such as "everybody liked it". */
  | { kind: 'no_change'; spend: AiSpend };

export interface CheckOutcome {
  check: VersionFindings;
  spend: AiSpend;
}

/** Every call is paid for. One that fails throws, an `AiSentError` if it may have been paid for. */
export interface RecipeAi {
  /** Watches a video on YouTube. */
  readVideo(watch_url: string): Promise<ReadOutcome>;
  /**
   * Watches a video from somewhere else until `signal` ends it. No copy of it is kept once the answer
   * is here.
   */
  readVideoFile(video: VideoFile, signal: AbortSignal): Promise<ReadOutcome>;
  /** Reads a web page's text or what a member pasted. */
  readText(text: string): Promise<ReadOutcome>;
  /** Reads the recipe written in pictures, each a JPEG as Base64. They are the pages of one recipe. */
  readPictures(pictures: string[]): Promise<PicturesOutcome>;
  rewrite(content: RecipeContent, change_note: string): Promise<RewriteOutcome>;
  /** Looks for problems in a recipe. `earlier` is what it said before it was changed, if known. */
  check(content: RecipeContent, earlier: RecipeContent | null): Promise<CheckOutcome>;
}

/**
 * The question was sent and may have been paid for, but no answer of any use came, or a video was
 * fetched for it in vain. Either counts as a use. When it was not sent, or the provider answered that
 * it did not do the work, any other error is thrown.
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
