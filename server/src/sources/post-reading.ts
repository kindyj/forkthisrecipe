import {
  AiSentError,
  PageError,
  VideoTooLargeError,
  type AiSpend,
  type Page,
  type PageVideo,
  type Ports,
  type ReadOutcome,
  type VideoFile,
} from '../ports/index.ts';
import { ReplyError } from '../reply-error.ts';

/**
 * Longer than the reels measured on 2026-12-25, 17 to 106 seconds. Google counts about 100 tokens
 * for each second of a video, so this is what bounds the cost of one.
 */
const MAX_WATCHED_SECS = 300;

/** The words hold no recipe, and the video could not be watched. `refusal` is for the member. */
export type UnwatchedOutcome = { kind: 'unwatched'; refusal: string; spend: AiSpend };

/**
 * Has the AI read a page, and watch the page's video when its words hold no recipe. This is for one
 * use of a member's, so what comes back or is thrown carries what both questions cost.
 */
export async function askAboutPage(
  { recipe_ai, video_files }: Pick<Ports, 'recipe_ai' | 'video_files'>,
  { text, video }: Page,
): Promise<ReadOutcome | UnwatchedOutcome> {
  const from_words = text ? await recipe_ai.readText(text) : undefined;
  // Only a post has or lacks a video. Any other page is its words.
  if (from_words && (from_words.kind === 'recipe' || video === undefined)) return from_words;

  const opened = await openVideo(video_files, video);
  if ('refusal' in opened) {
    // Nothing was asked, so nothing is counted.
    if (!from_words) throw new ReplyError(422, opened.refusal);
    return { kind: 'unwatched', refusal: opened.refusal, spend: from_words.spend };
  }
  try {
    const from_video = await recipe_ai.readVideoFile(opened);
    return { ...from_video, spend: addSpend(from_words?.spend, from_video.spend) };
  } catch (error) {
    throw from_words ? withSpend(error, from_words.spend) : error;
  } finally {
    // Whoever read it may hold it still, and then ends it.
    await opened.content.cancel().catch(() => {});
  }
}

async function openVideo(
  video_files: Ports['video_files'],
  video: PageVideo | null | undefined,
): Promise<VideoFile | { refusal: string }> {
  if (!video) return refuse('it has no video to watch');
  if (video.duration_secs === null) return refuse('its video could not be fetched');
  if (video.duration_secs > MAX_WATCHED_SECS) return refuse('its video is too long to watch');
  try {
    return await video_files.open(video.url);
  } catch (error) {
    if (error instanceof VideoTooLargeError) return refuse('its video is too long to watch');
    if (error instanceof PageError) return refuse('its video could not be fetched');
    throw error;
  }
}

function refuse(reason: string): { refusal: string } {
  return {
    refusal: `No recipe was found in the words of that Instagram post, and ${reason}. You can type the recipe in instead.`,
  };
}

/** An error of the second question, which now says that the first was paid for. */
function withSpend(error: unknown, spend: AiSpend): AiSentError {
  const message = error instanceof Error ? error.message : 'The video was not watched.';
  return new AiSentError(
    message,
    error instanceof AiSentError ? addSpend(spend, error.spend) : spend,
  );
}

function addSpend(first: AiSpend | undefined, second: AiSpend): AiSpend {
  if (!first) return second;
  const add = (one: number | null, other: number | null) =>
    one === null && other === null ? null : (one ?? 0) + (other ?? 0);
  return {
    model_id: second.model_id,
    input_tokens: add(first.input_tokens, second.input_tokens),
    output_tokens: add(first.output_tokens, second.output_tokens),
  };
}
