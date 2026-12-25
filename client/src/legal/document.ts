export const CONTACT_EMAIL = 'joshkindy@gmail.com';
export const EFFECTIVE_DATE = 'December 24, 2026';
export const YOUTUBE_TERMS_URL = 'https://www.youtube.com/t/terms' as const;
export const GOOGLE_PRIVACY_URL = 'https://policies.google.com/privacy' as const;

/** What both pages say first: where the service can be used today. */
export const AVAILABILITY_NOTICE =
  'You can create an account on the website. The iPhone app is not available yet.';

export const OPERATOR =
  'Fork This Recipe is run by Joshua Kindy, an individual in Michigan, United States, not a company. “We” means him.';

export const MINIMUM_AGE =
  'You must be at least 18 to have an account. We do not ask your age. If we learn that someone under 18 has an account, we will close it.';

/** Said on both pages. It is true whether or not the server has the button switched on. */
export const WAYS_TO_SIGN_IN =
  'You sign in with your email address and a password. Where the website shows a Google button, you may be able to use your Google account instead. If your email address already has an account here, we may ask for its password.';

export const ACCOUNT_DELETION = `To delete your account, go to Settings and choose “Delete my account”. If you do not see that button, write to ${CONTACT_EMAIL} and ask us to delete it.`;

export const HOUSEHOLD_CHANGES =
  'Leaving a household and removing a member have no button yet. Write to us and we will do it. The person who has been in the household longest can ask for another member to be removed.';

export const NOTICE_OF_CHANGES =
  'If a change matters, we email account holders at least 14 days before it takes effect.';

export const SERVICE_END =
  'We may end the service. If we do, we will try to tell you first, so that you can copy what you need.';

/** What each page covers, said once on each. */
export const COVERAGE =
  'the Fork This Recipe website at forkthisrecipe.com and, later, its iPhone app; “the app” below means either';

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
