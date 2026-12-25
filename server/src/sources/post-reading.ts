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
import { findPostSite, type PostSite } from './links.ts';
import type { VideoSlots } from './video-slots.ts';

/**
 * Longer than all but 2 of the 45 videos measured on 2026-12-25, most of them under 2 minutes. Google counts about 100 tokens
 * for each second of a video, so this is what bounds the cost of one.
 */
const MAX_WATCHED_SECS = 300;
/**
 * For everything about the video together, from asking its host to the AI's answer. Cloudflare waits
 * 125 seconds for the server, and an import also has 10 for the page, 30 for its words and 5 to
 * delete the video's copy: 105 in all.
 */
const VIDEO_TIMEOUT_MS = 60_000;
const BUSY_WAIT_SECS = 60;

const TOO_LONG = 'its video is too long to watch';
const NOT_FETCHED = 'its video could not be fetched';
/** What a video cost that was fetched and never asked about. */
const NOTHING_ASKED: AiSpend = { model_id: null, input_tokens: null, output_tokens: null };

/** The words hold no recipe, and the video could not be watched. `refusal` is for the member. */
export type UnwatchedOutcome = { kind: 'unwatched'; refusal: string; spend: AiSpend };

interface PageAskingOptions extends Pick<Ports, 'recipe_ai' | 'video_files'> {
  video_slots: VideoSlots;
}

/**
 * Has the AI read a page, and watch the page's video when its words hold no recipe. This is for one
 * use of a member's, so what comes back or is thrown carries what both questions cost.
 */
export async function askAboutPage(
  { recipe_ai, video_files, video_slots }: PageAskingOptions,
  { url, text, video }: Page,
  video_timeout_ms = VIDEO_TIMEOUT_MS,
): Promise<ReadOutcome | UnwatchedOutcome> {
  const site = findPostSite(url);
  // Only a post has or lacks a video. Any other page is its words.
  if (video === undefined || !site) return recipe_ai.readText(text);
  const readWords = async () => (text ? recipe_ai.readText(text) : undefined);

  const reason = whyNotWatched(video, site);
  if (!video || reason) {
    const from_words = await readWords();
    return from_words?.kind === 'recipe' ? from_words : unwatched(site, reason, from_words);
  }
  // Taken before the words are read, so that nobody pays for them and is then sent away.
  const free = video_slots.take();
  if (!free) {
    const message = 'Too many videos are being read just now. Try again in a minute.';
    throw new ReplyError(503, message, BUSY_WAIT_SECS);
  }
  try {
    const from_words = await readWords();
    if (from_words?.kind === 'recipe') return from_words;
    const signal = AbortSignal.timeout(video_timeout_ms);
    const opened = await openVideo(video_files, video, signal);
    if (typeof opened === 'string') return unwatched(site, opened, from_words);
    return await watch(recipe_ai, opened, signal, from_words?.spend);
  } finally {
    free();
  }
}

/** From here on the import counts as a use, whatever comes of it. */
async function watch(
  recipe_ai: Ports['recipe_ai'],
  video: VideoFile,
  signal: AbortSignal,
  spent?: AiSpend,
): Promise<ReadOutcome> {
  try {
    const from_video = await recipe_ai.readVideoFile(video, signal);
    return { ...from_video, spend: addSpend(spent, from_video.spend) };
  } catch (error) {
    // Such as that no AI is set up, which the member is told as it is.
    if (error instanceof ReplyError) throw error;
    const message = error instanceof Error ? error.message : 'The video was not watched.';
    const spend = error instanceof AiSentError ? error.spend : NOTHING_ASKED;
    throw new AiSentError(message, addSpend(spent, spend));
  } finally {
    video.close();
  }
}

/** What is known to stand in the way before the video is asked for. */
function whyNotWatched(video: PageVideo | null, { is_always_video }: PostSite): string {
  if (!video) return is_always_video ? NOT_FETCHED : 'it has no video to watch';
  if (video.duration_secs === null) return NOT_FETCHED;
  return video.duration_secs > MAX_WATCHED_SECS ? TOO_LONG : '';
}

/** Gives the video, or the reason why it cannot be watched. */
async function openVideo(
  video_files: Ports['video_files'],
  { url }: PageVideo,
  signal: AbortSignal,
): Promise<VideoFile | string> {
  try {
    return await video_files.open(url, signal);
  } catch (error) {
    if (error instanceof VideoTooLargeError) return TOO_LONG;
    if (error instanceof PageError) return NOT_FETCHED;
    throw error;
  }
}

function unwatched(
  { post_name }: PostSite,
  reason: string,
  from_words: ReadOutcome | undefined,
): UnwatchedOutcome {
  const words = from_words
    ? `No recipe was found in the words of that ${post_name}`
    : `That ${post_name} has no caption`;
  const refusal = `${words}, and ${reason}. You can type the recipe in instead.`;
  // Nothing was asked, so nothing is counted.
  if (!from_words) throw new ReplyError(422, refusal);
  return { kind: 'unwatched', refusal, spend: from_words.spend };
}

function addSpend(first: AiSpend | undefined, second: AiSpend): AiSpend {
  if (!first) return second;
  const add = (one: number | null, other: number | null) =>
    one === null && other === null ? null : (one ?? 0) + (other ?? 0);
  return {
    model_id: second.model_id ?? first.model_id,
    input_tokens: add(first.input_tokens, second.input_tokens),
    output_tokens: add(first.output_tokens, second.output_tokens),
  };
}
