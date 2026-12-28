/**
 * The words of the landing page. The screen shows them, and the server writes the same ones into
 * the page it sends for `/`, so that they can be read without running a script.
 */
export const LANDING_WORDS = {
  site_name: 'Fork This Recipe',
  title: 'Fork This Recipe: never lose what you changed in a recipe',
  description:
    'Bring in a recipe from a YouTube video, a Facebook or Instagram reel, a web page or your own text. Cook it, say what you changed, and keep every version.',
  pitch: 'Never lose what you changed in a recipe or whether you liked it.',
  steps: [
    {
      words:
        'Bring in a recipe from a YouTube video, a Facebook or Instagram reel, a web page or your own text. AI reads the recipe from a link or pasted text. You can also type one in.',
      picture_path: '/landing/add-a-recipe.webp',
      picture_words: 'Adding a recipe: paste a link, paste text or type it in.',
    },
    {
      words: 'Cook it and say what you changed and what to try next time.',
      picture_path: '/landing/log-a-cooking.webp',
      picture_words: 'Logging a cooking: how it was, when, and what you changed.',
    },
    {
      words: 'Keep every version, with one marked as yours.',
      picture_path: '/landing/keep-every-version.webp',
      picture_words: 'The versions of a recipe, with version 3 marked as our version.',
    },
  ],
  kroger_heading: 'Add ingredients to a Kroger cart',
  kroger:
    'Choose from the products Kroger lists for the ingredients of a recipe, and choose pickup or delivery. You can choose a store too. The products go into your own cart at Kroger, after you sign in and agree there. Fork This Recipe is not part of Kroger.',
  cost_heading: 'What it costs',
  cost: 'Free to keep and cook from; a small free allowance of AI use.',
  sign_up: 'Sign up',
  sign_in: 'Sign in',
} as const;

/** The words of the links to the two legal pages at the foot of a screen. */
export const LEGAL_LINK_WORDS = {
  privacy: 'Privacy policy',
  terms: 'Terms of use',
} as const;

/** The size of every picture on the landing page, in the pixels of the screen it was taken from. */
export const LANDING_PICTURE_SIZE = { width_px: 390, height_px: 420 };
