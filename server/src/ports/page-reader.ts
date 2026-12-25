/** A video a page shows, which the AI can watch when the page's words hold no recipe. */
export interface PageVideo {
  /** An https address, written by a stranger. */
  url: string;
  /** How long it plays, or null when the page does not say. */
  duration_secs: number | null;
}

/** What the AI and the credit need of a web page. */
export interface Page {
  /** Where the page is, after any redirects. */
  url: string;
  /** The page's recipe data if it has any, otherwise its text. Written by a stranger. */
  text: string;
  title: string | null;
  author_name: string | null;
  /** An https address. */
  author_url: string | null;
  /** On a site whose posts can be videos: the post's own, or null when it has none to watch. */
  video?: PageVideo | null;
}

/** What a page says, wherever it is. */
export type PageContent = Omit<Page, 'url'>;

export interface PageReader {
  /** Reads a page anybody on the internet can. Throws a `PageError` for any other. */
  readPage(url: string): Promise<Page>;
}

/** The reason is for tests and never for the visitor, whom it could tell about private networks. */
export class PageError extends Error {}
