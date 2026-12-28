export const CONTACT_EMAIL = 'contact@forkthisrecipe.com';
export const EFFECTIVE_DATE = 'December 28, 2026';
export const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms' as const;
export const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy' as const;

/** Who the operator is, how to reach him, and what each page covers. Said on both. */
export const OPERATOR = `Fork This Recipe is run by Joshua Kindy, an individual in Michigan, United States (“we”). Contact: ${CONTACT_EMAIL}.`;
export const COVERAGE = 'the website forkthisrecipe.com and any Fork This Recipe app';

export const LATEST_VERSION = 'The date at the top shows the latest version.';

/** The words of a legal page. A section reads as its paragraphs, its list, then its closing. */
export interface LegalDocument {
  title: string;
  intro: readonly string[];
  sections: readonly LegalSection[];
}

export interface LegalSection {
  heading: string;
  paragraphs: readonly string[];
  bullets?: readonly string[];
  closing?: readonly string[];
}
