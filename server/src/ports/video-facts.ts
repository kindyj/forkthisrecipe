export interface VideoFacts {
  title: string | null;
  creator_name: string | null;
  /** An https address. */
  creator_url: string | null;
}

export interface VideoFactsReader {
  /** What the video's site says of it. A failure is thrown. */
  readFacts(watch_url: string): Promise<VideoFacts>;
}
