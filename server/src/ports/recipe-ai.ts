import type { NamedDish, RecipeContent, VersionFindings, WebSearch } from '@forkthisrecipe/shared';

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

/** For a use that counts though nothing was asked. */
export const NOTHING_ASKED: AiSpend = { model_id: null, input_tokens: null, output_tokens: null };

/** What two questions cost together. */
export function addSpend(first: AiSpend, second: AiSpend): AiSpend {
  const add = (one: number | null, other: number | null) =>
    one === null && other === null ? null : (one ?? 0) + (other ?? 0);
  return {
    model_id: second.model_id ?? first.model_id,
    input_tokens: add(first.input_tokens, second.input_tokens),
    output_tokens: add(first.output_tokens, second.output_tokens),
  };
}

export type ReadOutcome =
  | { kind: 'recipe'; content: RecipeContent; spend: AiSpend }
  | { kind: 'not_a_recipe'; spend: AiSpend };

/** What pictures show when no written recipe can be read in them. */
export type SeenInstead =
  /** Food of some kind, but it cannot be told which dish. */
  | 'food'
  /** Plainly no food and no recipe. */
  | 'not_food'
  /** Blurred, dark or cut off, or it cannot be told what they show. */
  | 'unreadable';

/** `is_search_needed` is whether the AI says that it would have to look up what is in the dish. */
interface DishFound {
  kind: 'dish';
  dish: NamedDish;
  is_search_needed: boolean;
  spend: AiSpend;
}

export type PicturesOutcome =
  | { kind: 'recipe'; content: RecipeContent; spend: AiSpend }
  /** They show a dish, and no recipe is written in them. */
  | DishFound
  | { kind: 'no_recipe'; seen: SeenInstead; spend: AiSpend };

export type RewriteOutcome =
  | { kind: 'recipe'; content: RecipeContent; change_summary: string; spend: AiSpend }
  /** The note does not say what to change, such as "everybody liked it". */
  | { kind: 'no_change'; spend: AiSpend };

export interface CheckOutcome {
  check: VersionFindings;
  spend: AiSpend;
}

export type DishOutcome =
  | DishFound
  /** Plainly nothing to eat or drink, or it cannot be told what is meant. */
  | { kind: 'no_dish'; why: 'no_food' | 'unclear'; spend: AiSpend };

/**
 * `web_search` is null when the web was not searched. `queries_count` is how many queries the answer
 * says there were, or null when what it says of them cannot be read.
 */
export type RecreationOutcome = { queries_count: number | null } & (
  | {
      kind: 'recreation';
      /** By its proper names, which may differ from those it was asked for by. */
      dish: NamedDish;
      content: RecipeContent;
      web_search: WebSearch | null;
      spend: AiSpend;
    }
  /** The AI does not know the dish and, if it may search, did not find it. */
  | { kind: 'unknown'; web_search: WebSearch | null; spend: AiSpend }
);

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
  /**
   * Reads the recipe written in pictures, each a JPEG as Base64, or says which dish they show. They
   * are the pages of one recipe, or show one dish.
   */
  readPictures(pictures: string[]): Promise<PicturesOutcome>;
  rewrite(content: RecipeContent, change_note: string): Promise<RewriteOutcome>;
  /** Looks for problems in a recipe. `earlier` is what it said before it was changed, if known. */
  check(content: RecipeContent, earlier: RecipeContent | null): Promise<CheckOutcome>;
  /** Says which dish a member's words name. It never searches the web. */
  nameDish(dish_text: string, signal: AbortSignal): Promise<DishOutcome>;
  /**
   * Writes a recipe for making something like a dish. With `may_search` the AI is told to search the
   * web first, which is paid for by the search. Whether it does, and how often, is up to it.
   */
  recreate(
    dish: NamedDish,
    options: { may_search: boolean; signal: AbortSignal },
  ): Promise<RecreationOutcome>;
}

/**
 * The question was sent and may have been paid for, but no answer of any use came, or a video was
 * fetched for it in vain. Either counts as a use. When it was not sent, or the provider answered that
 * it did not do the work, any other error is thrown.
 */
export class AiSentError extends Error {
  readonly spend: AiSpend;
  /** How many web searches were reported before it failed, or null when that is not known. */
  readonly queries_count: number | null;

  constructor(message: string, spend: AiSpend, queries_count: number | null = null) {
    super(message);
    this.spend = spend;
    this.queries_count = queries_count;
  }
}

export class AiNotSetUpError extends ReplyError {
  constructor() {
    super(503, 'Reading recipes with AI is not set up yet. You can type the recipe in instead.');
  }
}
