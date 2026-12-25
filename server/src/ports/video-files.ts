import { PageError } from './page-reader.ts';

/**
 * Of 16 Instagram videos measured on 2026-12-25 the longest took 0.29 MB a second, at which five
 * minutes fit, the most that is watched. The heaviest took 0.38, at which four do. Of 29 Facebook
 * videos none took more than 0.11.
 */
export const MAX_VIDEO_BYTES = 100_000_000;

/** A video being fetched. Nothing of it is kept: it is read once, as fast as it is passed on. */
export interface VideoFile {
  mime_type: 'video/mp4';
  /** What the host says. Whoever passes the content on fails if there is more or less. */
  size_bytes: number;
  content: ReadableStream<Uint8Array>;
  /** Ends the connection to the host at once, also while the content is being read. */
  close(): void;
}

export interface VideoFiles {
  /**
   * Starts fetching a post's video, which `signal` ends at any point. Close it when done with it.
   * Throws a `PageError` for one that cannot be had.
   */
  open(url: string, signal: AbortSignal): Promise<VideoFile>;
}

export class VideoTooLargeError extends PageError {}
